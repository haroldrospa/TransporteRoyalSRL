import { supabase } from '@/integrations/supabase/client';
import { Conduce, Region } from '@/types/conduces';
import { Cliente } from '@/types/cliente';
import { mapDbClienteToCliente } from '../dataMappers';
import { 
  readExcelFile, 
  getJsonFromWorksheet,
  extractConduceRows,
  validateExcelRows 
} from './excelReader';
import { 
  mapExcelRowsToConduces, 
  mapConducesToDbFormat 
} from './conduceMapper';
import { 
  fetchClientes, 
  insertConduces,
  createEmptyClientes,
  createOrFetchClientesByRnc
} from './databaseOperations';
import { extractFersuazRows, validateFersuazRows } from './fersuazExtractor';
import { mapFersuazRowsToConduces } from './fersuazMapper';
import { extractGenericRows, validateGenericRows } from './genericExtractor';
import { mapGenericRowsToConduces } from './genericMapper';
import {
  extractConducesFromSpreadsheetFile,
  inferZonaFromLocation,
} from '@/utils/conduceFileExtractor';
import { matchClienteFromExtracted } from '@/utils/conducePhotoExtractor';

export type ImportFormatType = 'asignados' | 'sin_asignar';

export interface ExcelProcessResult {
  success: boolean;
  message: string;
  conduces?: Conduce[];
  errors?: string[];
  createdClients?: string[];
  duplicateConduces?: Array<{
    numeroConduce: string;
    numeroFactura: string;
    numeroCliente: string;
    razonSocial?: string;
  }>;
}

/**
 * Processes an Excel file with conduces and imports them into the database
 */
export const processConduceExcel = async (
  file: File, 
  laboratorio: string,
  fechaCarga: string,
  fechaSalida: string, 
  region: Region,
  forceDuplicates: boolean = false,
  formatType: ImportFormatType = 'asignados'
): Promise<ExcelProcessResult> => {
  try {
    const lowerName = file.name.toLowerCase();
    const isInnovacionQuimica = laboratorio === 'Innovacion Quimica';

    // Innovacion Quimica uses its dedicated multi-sheet/multi-table Excel & CSV importer
    if (isInnovacionQuimica && formatType !== 'sin_asignar') {
      if (
        !lowerName.endsWith('.xlsx') &&
        !lowerName.endsWith('.xls') &&
        !lowerName.endsWith('.csv')
      ) {
        return {
          success: false,
          message: 'El archivo para Innovacion Quimica debe ser Excel (.xlsx, .xls) o CSV (.csv)',
          errors: ['Formato de archivo inválido']
        };
      }
      return await processInnovacionQuimicaFile(file, fechaSalida, region, forceDuplicates);
    }

    // Validate file type for other laboratories
    if (!lowerName.endsWith('.xlsx')) {
      return {
        success: false,
        message: 'El archivo debe ser de tipo Excel (.xlsx)',
        errors: ['Formato de archivo inválido']
      };
    }

    console.log('Processing Excel file:', file.name, 'Size:', (file.size / 1024).toFixed(2), 'KB');
    console.log('Laboratorio:', laboratorio, 'Format:', formatType);

    // Read the Excel file
    let worksheet;
    try {
      worksheet = await readExcelFile(file);
    } catch (error) {
      console.error('Error reading Excel file:', error);
      return { 
        success: false, 
        message: 'No se pudo leer el archivo Excel', 
        errors: [(error as Error).message]
      };
    }
    
    let jsonData;
    try {
      jsonData = getJsonFromWorksheet(worksheet);
      console.log('Excel data (first 2 rows):', jsonData.slice(0, 2));
      console.log('Total rows found:', jsonData.length);
    } catch (error) {
      console.error('Error converting worksheet to JSON:', error);
      return { 
        success: false, 
        message: 'Error al procesar la estructura del archivo Excel', 
        errors: [(error as Error).message]
      };
    }
    
    // Validate if the Excel has data
    if (!jsonData || jsonData.length === 0) {
      return { 
        success: false, 
        message: 'El archivo Excel no contiene datos',
        errors: ['Archivo vacío o sin datos reconocibles']
      };
    }

    // "Sin asignar" format takes precedence regardless of laboratorio
    if (formatType === 'sin_asignar') {
      return await processGenericExcel(jsonData, fechaSalida, region, forceDuplicates, laboratorio);
    }

    // Use different processing based on laboratorio
    if (laboratorio === 'Fersuaz' || laboratorio === 'Taapharmaceutica' || laboratorio === 'Krishpar Care Dominicana' || laboratorio === 'Krishpar care dominicana') {
      return await processFersuazExcel(jsonData, fechaSalida, region, forceDuplicates, laboratorio);
    } else {
      return await processLAMExcel(jsonData, laboratorio, fechaCarga, fechaSalida, region, forceDuplicates);
    }
  } catch (error) {
    console.error('Error processing Excel file:', error);
    return { 
      success: false, 
      message: 'Error al procesar el archivo Excel', 
      errors: [(error as Error).message]
    };
  }
};

function isoToDmy(iso?: string | null, fallback?: string): string {
  if (!iso) return fallback || '';
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) return `${m[3]}/${m[2]}/${m[1]}`;
  return iso;
}

/**
 * Process Innovacion Quimica Excel (.xlsx, .xls) or CSV (.csv) format:
 * Fecha de carga | Factura / Conduce | Nombre Cliente | Bultos | PROVINCIA | DIRECCION | TELEFONO
 * Supports multiple sheets and multiple stacked tables per sheet, skips blank & TOTAL rows,
 * matches existing clients by name/province/alias, and auto-creates missing clients starting at 20500.
 */
async function processInnovacionQuimicaFile(
  file: File,
  fechaSalida: string,
  defaultRegion: Region,
  forceDuplicates: boolean
): Promise<ExcelProcessResult> {
  console.log('Processing Innovacion Quimica file:', file.name);

  let extraction;
  try {
    extraction = await extractConducesFromSpreadsheetFile(file, 'Innovacion Quimica');
  } catch (error) {
    return {
      success: false,
      message: 'No se pudo leer el archivo de Innovacion Quimica',
      errors: [(error as Error).message]
    };
  }

  const validRows = extraction.rows.filter(
    (r) => r.extracted.numeroConduce && (r.extracted.establecimiento || r.extracted.cliente)
  );
  const invalidCount = extraction.rows.length - validRows.length;

  if (validRows.length === 0) {
    return {
      success: false,
      message: 'No se encontraron conduces válidos en el archivo',
      errors: [
        'Formato esperado: Fecha de carga | Factura / Conduce | Nombre Cliente | Bultos | PROVINCIA | DIRECCION | TELEFONO'
      ]
    };
  }

  // Deduplicate rows within the same file by numeroConduce
  const seenInFile = new Set<string>();
  const uniqueRows = [];
  const inFileDuplicates: string[] = [];
  for (const row of validRows) {
    const num = row.extracted.numeroConduce.trim();
    if (seenInFile.has(num)) {
      inFileDuplicates.push(num);
      continue;
    }
    seenInFile.add(num);
    uniqueRows.push(row);
  }

  // 1. Check duplicate conduces in DB BEFORE creating any new clients
  if (!forceDuplicates) {
    const conduceNumbers = uniqueRows.map((r) => r.extracted.numeroConduce.trim());
    const { data: existingConduces, error: existingError } = await supabase
      .from('conduces')
      .select('numero_conduce, numero_factura, numero_cliente, razon_social')
      .in('numero_conduce', conduceNumbers);

    if (existingError) {
      return {
        success: false,
        message: 'Error al verificar conduces duplicados',
        errors: [existingError.message]
      };
    }

    const duplicateConduces =
      existingConduces?.map((existing) => ({
        numeroConduce: existing.numero_conduce,
        numeroFactura: existing.numero_factura,
        numeroCliente: existing.numero_cliente,
        razonSocial: existing.razon_social,
      })) || [];

    if (duplicateConduces.length > 0) {
      return {
        success: false,
        message: `Se encontraron ${duplicateConduces.length} conduces que ya existen en la base de datos`,
        errors: ['Algunos conduces ya existen en la base de datos'],
        duplicateConduces,
      };
    }
  }

  // 2. Fetch existing clients for fuzzy matching and sequential code allocation from 20500
  let workingClientes: Cliente[];
  try {
    workingClientes = [...(await fetchClientes())];
  } catch (error) {
    return {
      success: false,
      message: 'Error al obtener clientes de la base de datos',
      errors: [(error as Error).message]
    };
  }

  const START_CLIENT_NUMBER = 20500;
  const usedClientNumbers = new Set<number>();
  const registerCode = (raw?: string | number | null) => {
    if (raw === null || raw === undefined) return;
    const clean = String(raw).trim();
    if (/^\d{1,7}$/.test(clean)) {
      const val = parseInt(clean, 10);
      if (!isNaN(val) && val >= START_CLIENT_NUMBER) {
        usedClientNumbers.add(val);
      }
    }
  };
  workingClientes.forEach((c) => {
    registerCode(c.numeroCliente);
    registerCode(c.rnc);
  });

  const allocateNextClientCode = (): string => {
    let candidate = START_CLIENT_NUMBER;
    while (usedClientNumbers.has(candidate)) {
      candidate++;
    }
    usedClientNumbers.add(candidate);
    return String(candidate);
  };

  const fallbackZone: 'Norte' | 'Sur' | 'Este' =
    defaultRegion === 'Sur' ? 'Sur' : defaultRegion === 'Este' ? 'Este' : 'Norte';

  const conducesToInsert: Partial<Conduce>[] = [];
  const createdClientsSummary: string[] = [];

  for (const row of uniqueRows) {
    const ext = row.extracted;
    const match = matchClienteFromExtracted(ext, workingClientes);
    let client = match.cliente;

    if (client) {
      // Enrich existing client address/phone if currently missing
      const updates: Record<string, string> = {};
      if (!client.direccion?.trim() && ext.direccion?.trim()) {
        updates.direccion = ext.direccion.trim();
      }
      if (!client.contacto?.trim() && ext.telefono?.trim()) {
        updates.contacto = ext.telefono.trim();
      }
      if (Object.keys(updates).length > 0 && client.id) {
        await supabase
          .from('clientes')
          .update({ ...updates, updated_at: new Date().toISOString() })
          .eq('id', client.id);
        client = { ...client, ...updates };
        workingClientes = workingClientes.map((c) => (c.id === client!.id ? client! : c));
      }
    } else {
      // Create new client starting at 20500 with full extracted data
      const newCode = allocateNextClientCode();
      const inferredZone = ext.ciudad
        ? inferZonaFromLocation(ext.ciudad, workingClientes)
        : fallbackZone;

      const newClientPayload = {
        numero_cliente: newCode,
        rnc: newCode,
        razon_social: (ext.establecimiento || ext.cliente).trim(),
        ciudad: (ext.ciudad || '').trim().toUpperCase(),
        direccion: (ext.direccion || '').trim(),
        ubicacion: null,
        zona: inferredZone,
        encomendado: '',
        ruta: '0',
        contacto: (ext.telefono || '').trim(),
      };

      const { data: insertedClient, error: insertClientError } = await supabase
        .from('clientes')
        .insert(newClientPayload)
        .select()
        .single();

      if (insertClientError || !insertedClient) {
        return {
          success: false,
          message: `Error al crear el cliente "${newClientPayload.razon_social}"`,
          errors: [insertClientError?.message || 'Error desconocido al registrar cliente'],
        };
      }

      client = mapDbClienteToCliente(insertedClient);
      workingClientes.push(client);
      createdClientsSummary.push(`${client.numeroCliente} - ${client.razonSocial}`);
    }

    const rowRegion: Region =
      client.zona === 'Sur' || client.zona === 'Este' || client.zona === 'Norte'
        ? client.zona
        : ext.ciudad
          ? inferZonaFromLocation(ext.ciudad, workingClientes)
          : fallbackZone;

    const numConduce = ext.numeroConduce.trim();
    const numFactura = (ext.numeroFactura || numConduce).trim();

    conducesToInsert.push({
      numeroConduce: numConduce,
      numeroFactura: numFactura,
      numeroCliente: client.numeroCliente,
      cantidadBultos: Math.max(1, Number(ext.cantidadBultos) || 1),
      razonSocial: client.razonSocial,
      ciudad: client.ciudad || ext.ciudad.toUpperCase(),
      fechaCarga: isoToDmy(ext.fecha, fechaSalida),
      fechaEntrega: fechaSalida,
      region: rowRegion,
      laboratorio: 'Innovacion Quimica',
      encomendado: client.encomendado || '',
      estado: 'En tránsito',
    });
  }

  // 3. Insert conduces into database
  try {
    const dbConduces = mapConducesToDbFormat(conducesToInsert);
    await insertConduces(dbConduces);
  } catch (error) {
    return {
      success: false,
      message: 'Error al guardar conduces en la base de datos',
      errors: [(error as Error).message],
    };
  }

  const warnings: string[] = [];
  if (invalidCount > 0) {
    warnings.push(`Se omitieron ${invalidCount} fila(s) incompletas del archivo`);
  }
  if (inFileDuplicates.length > 0) {
    warnings.push(
      `Se omitieron ${inFileDuplicates.length} conduce(s) repetidos dentro del mismo archivo (${inFileDuplicates.join(', ')})`
    );
  }

  return {
    success: true,
    message: `Se importaron ${conducesToInsert.length} conduces de Innovacion Quimica exitosamente${
      createdClientsSummary.length > 0
        ? ` (${createdClientsSummary.length} cliente(s) nuevo(s) creado(s))`
        : ''
    }`,
    conduces: conducesToInsert as Conduce[],
    createdClients: createdClientsSummary.length > 0 ? createdClientsSummary : undefined,
    errors: warnings.length > 0 ? warnings : undefined,
  };
}

/**
 * Process generic ("Sin asignar") Excel format:
 * Fecha | Conduce # | Cliente | Bultos | Destino
 * Conduces are imported without numero_cliente; razon_social/ciudad are filled from the file.
 */
async function processGenericExcel(
  jsonData: any[],
  fechaSalida: string,
  region: Region,
  forceDuplicates: boolean,
  laboratorio: string
): Promise<ExcelProcessResult> {
  console.log(`Processing GENERIC ("Sin asignar") format Excel for ${laboratorio}`);

  const excelRows = extractGenericRows(jsonData);
  if (excelRows.length === 0) {
    return {
      success: false,
      message: 'No se pudieron extraer filas del archivo Excel',
      errors: ['Formato esperado: Fecha | Conduce # | Cliente | Bultos | Destino']
    };
  }

  const { validRows, invalidRows } = validateGenericRows(excelRows);
  if (validRows.length === 0) {
    return {
      success: false,
      message: 'No se encontraron datos válidos en el archivo Excel',
      errors: [
        'Todas las filas contienen errores o datos faltantes',
        'Formato esperado: Fecha | Conduce # | Cliente | Bultos | Destino'
      ]
    };
  }

  const conduces = mapGenericRowsToConduces(validRows, fechaSalida, region, laboratorio);

  // Duplicate check
  if (!forceDuplicates) {
    const { data: existingConduces, error: existingError } = await supabase
      .from('conduces')
      .select('numero_conduce, numero_factura, numero_cliente, razon_social')
      .in('numero_conduce', conduces.map(c => c.numeroConduce!));

    if (existingError) {
      return {
        success: false,
        message: 'Error al verificar conduces duplicados',
        errors: [existingError.message]
      };
    }

    const duplicateConduces = existingConduces?.map(existing => ({
      numeroConduce: existing.numero_conduce,
      numeroFactura: existing.numero_factura,
      numeroCliente: existing.numero_cliente,
      razonSocial: existing.razon_social
    })) || [];

    if (duplicateConduces.length > 0) {
      return {
        success: false,
        message: `Se encontraron ${duplicateConduces.length} conduces que ya existen en la base de datos`,
        errors: [`Algunos conduces ya existen en la base de datos`],
        duplicateConduces
      };
    }
  }

  try {
    const dbConduces = mapConducesToDbFormat(conduces);
    await insertConduces(dbConduces);
  } catch (error) {
    return {
      success: false,
      message: 'Error al guardar conduces en la base de datos',
      errors: [(error as Error).message]
    };
  }

  const warnings: string[] = [];
  warnings.push(`Los ${conduces.length} conduces fueron importados como "Sin asignar" (sin número de cliente)`);
  if (invalidRows.length > 0) {
    warnings.push(`Se omitieron ${invalidRows.length} filas con datos incompletos`);
  }

  return {
    success: true,
    message: `Se importaron ${conduces.length} conduces (sin asignar) exitosamente`,
    conduces: conduces as Conduce[],
    errors: warnings
  };
}

/**
 * Process Fersuaz Excel format: Fecha de carga | Factura/Conduce | RNC | Bultos
 */
async function processFersuazExcel(
  jsonData: any[],
  fechaSalida: string,
  region: Region,
  forceDuplicates: boolean,
  laboratorio: string = 'Fersuaz'
): Promise<ExcelProcessResult> {
  console.log(`Processing ${laboratorio} format Excel`);

  // Extract Fersuaz rows
  const excelRows = extractFersuazRows(jsonData);
  console.log(`Extracted ${excelRows.length} Fersuaz rows from Excel`);

  if (excelRows.length === 0) {
    return { 
      success: false, 
      message: 'No se pudieron extraer filas del archivo Excel', 
      errors: ['No se encontraron datos con el formato esperado para Fersuaz']
    };
  }

  // Validate rows
  const { validRows, invalidRows } = validateFersuazRows(excelRows);

  if (validRows.length === 0) {
    return { 
      success: false, 
      message: 'No se encontraron datos válidos en el archivo Excel',
      errors: [
        'Todas las filas contienen errores o datos faltantes',
        'Formato esperado: Fecha de carga | Factura/Conduce | RNC | Bultos',
        ...invalidRows.map(row => `Fila inválida: conduce=${row.numeroConduce}, rnc=${row.rnc}, bultos=${row.cantidadBultos}`)
      ]
    };
  }

  console.log(`Found ${validRows.length} valid Fersuaz rows and ${invalidRows.length} invalid rows`);

  // Get unique RNCs from valid rows
  const rncList = validRows.map(row => row.rnc);
  
  // Create or fetch clients by RNC
  let clientesByRnc: Map<string, any>;
  let createdRncs: string[] = [];
  
  try {
    const zone: 'Norte' | 'Sur' | 'Este' = region === 'Sur' ? 'Sur' : region === 'Este' ? 'Este' : 'Norte';
    const result = await createOrFetchClientesByRnc(rncList, zone);
    clientesByRnc = result.clientesByRnc;
    createdRncs = result.createdRncs;
  } catch (error) {
    console.error('Error creating/fetching clients by RNC:', error);
    return { 
      success: false, 
      message: 'Error al procesar clientes por RNC', 
      errors: [(error as Error).message]
    };
  }

  // Map rows to conduces
  const conduces = mapFersuazRowsToConduces(validRows, clientesByRnc, fechaSalida, region, laboratorio);

  // Check for duplicates
  if (!forceDuplicates) {
    console.log('Checking for duplicate conduces...');
    const { data: existingConduces, error: existingError } = await supabase
      .from('conduces')
      .select('numero_conduce, numero_factura, numero_cliente, razon_social')
      .in('numero_conduce', conduces.map(c => c.numeroConduce));
    
    if (existingError) {
      console.error('Error checking for duplicates:', existingError);
      return { 
        success: false, 
        message: 'Error al verificar conduces duplicados', 
        errors: [existingError.message]
      };
    }
    
    const duplicateConduces = existingConduces?.map(existing => ({
      numeroConduce: existing.numero_conduce,
      numeroFactura: existing.numero_factura,
      numeroCliente: existing.numero_cliente,
      razonSocial: existing.razon_social
    })) || [];
    
    if (duplicateConduces.length > 0) {
      console.log(`Found ${duplicateConduces.length} duplicate conduces`);
      return { 
        success: false, 
        message: `Se encontraron ${duplicateConduces.length} conduces que ya existen en la base de datos`, 
        errors: [`Error al insertar conduces: Algunos conduces ya existen en la base de datos`],
        duplicateConduces
      };
    }
  }

  // Insert conduces
  try {
    const dbConduces = mapConducesToDbFormat(conduces);
    await insertConduces(dbConduces);
    console.log(`Successfully inserted ${conduces.length} ${laboratorio} conduces into database`);
  } catch (error) {
    console.error('Error inserting conduces into database:', error);
    return { 
      success: false, 
      message: 'Error al guardar conduces en la base de datos', 
      errors: [(error as Error).message]
    };
  }

  // Build warnings
  const warnings: string[] = [];
  if (createdRncs.length > 0) {
    warnings.push(`${createdRncs.length} cliente(s) creados automáticamente por RNC`);
    createdRncs.forEach(rnc => warnings.push(`Cliente creado con RNC: ${rnc}`));
  }
  if (invalidRows.length > 0) {
    warnings.push(`Se omitieron ${invalidRows.length} filas con datos incompletos o inválidos`);
  }

  return { 
    success: true, 
    message: `Se importaron ${conduces.length} conduces de ${laboratorio} exitosamente${warnings.length > 0 ? ' (con advertencias)' : ''}`, 
    conduces: conduces as Conduce[],
    errors: warnings.length > 0 ? warnings : undefined,
    createdClients: createdRncs.length > 0 ? createdRncs : undefined
  };
}

/**
 * Process LAM Excel format (original format)
 */
async function processLAMExcel(
  jsonData: any[],
  laboratorio: string,
  fechaCarga: string,
  fechaSalida: string,
  region: Region,
  forceDuplicates: boolean
): Promise<ExcelProcessResult> {
  console.log('Processing LAM format Excel');

  // Fetch all clients to match with the imported conduces
  let clientes;
  try {
    clientes = await fetchClientes();
    console.log(`Found ${clientes.length} clientes in database`);
  } catch (error) {
    console.error('Error fetching clientes from database:', error);
    return { 
      success: false, 
      message: 'Error al obtener clientes de la base de datos', 
      errors: [(error as Error).message]
    };
  }
  
  // Process each row from the Excel
  const excelRows = extractConduceRows(jsonData);
  console.log(`Extracted ${excelRows.length} rows from Excel`);
  
  if (excelRows.length === 0) {
    return { 
      success: false, 
      message: 'No se pudieron extraer filas del archivo Excel', 
      errors: ['No se encontraron datos con el formato esperado']
    };
  }
  
  // Filter out invalid rows
  const { validRows, invalidRows } = validateExcelRows(excelRows);
  
  if (validRows.length === 0) {
    console.error('No valid rows found after processing');
    return { 
      success: false, 
      message: 'No se encontraron datos válidos en el archivo Excel',
      errors: [
        'Todas las filas contienen errores o datos faltantes',
        ...invalidRows.map(row => `Fila inválida: ${JSON.stringify(row)}`)
      ]
    };
  }
  
  console.log(`Found ${validRows.length} valid rows and ${invalidRows.length} invalid rows`);
  
  // Check for missing clientes in the database and create them if necessary
  const clientesMap = new Map();
  clientes.forEach(cliente => clientesMap.set(cliente.numeroCliente, cliente));
  
  // Identify missing client numbers
  const missingClienteNumbers = validRows
    .filter(row => !clientesMap.has(row.numeroCliente))
    .map(row => row.numeroCliente);
  
  const uniqueMissingClienteNumbers = [...new Set(missingClienteNumbers)];
  
  let warnings: string[] = [];
  let createdClients: string[] = [];
  
  // If there are missing clients, create them with minimal data
  if (uniqueMissingClienteNumbers.length > 0) {
    console.log(`Creating ${uniqueMissingClienteNumbers.length} missing clients with minimal data`);
    warnings.push(`${uniqueMissingClienteNumbers.length} cliente(s) no existían y se crearon con datos vacíos`);
    uniqueMissingClienteNumbers.forEach(num => warnings.push(`Cliente creado: ${num}`));
    createdClients = [...uniqueMissingClienteNumbers];
    
    try {
      const zone: 'Norte' | 'Sur' | 'Este' = region === 'Sur' ? 'Sur' : region === 'Este' ? 'Este' : 'Norte';
      const newClientes = await createEmptyClientes(uniqueMissingClienteNumbers, zone);
      clientes = [...clientes, ...newClientes];
      newClientes.forEach(cliente => clientesMap.set(cliente.numeroCliente, cliente));
      console.log(`Successfully created ${newClientes.length} empty clients`);
    } catch (error) {
      console.error('Error creating empty clients:', error);
      return { 
        success: false, 
        message: 'Error al crear clientes vacíos', 
        errors: [(error as Error).message]
      };
    }
  }
  
  // Map Excel rows to Conduces entities with data from clientes
  const conduces = mapExcelRowsToConduces(
    validRows, 
    clientes,
    laboratorio,
    fechaCarga, 
    fechaSalida,
    region
  );
  
  // Check for duplicates before inserting
  if (!forceDuplicates) {
    console.log('Checking for duplicate conduces...');
    const { data: existingConduces, error: existingError } = await supabase
      .from('conduces')
      .select('numero_conduce, numero_factura, numero_cliente, razon_social')
      .in('numero_conduce', conduces.map(c => c.numeroConduce));
    
    if (existingError) {
      console.error('Error checking for duplicates:', existingError);
      return { 
        success: false, 
        message: 'Error al verificar conduces duplicados', 
        errors: [existingError.message]
      };
    }
    
    const duplicateConduces = existingConduces?.map(existing => ({
      numeroConduce: existing.numero_conduce,
      numeroFactura: existing.numero_factura,
      numeroCliente: existing.numero_cliente,
      razonSocial: existing.razon_social
    })) || [];
    
    if (duplicateConduces.length > 0) {
      console.log(`Found ${duplicateConduces.length} duplicate conduces`);
      return { 
        success: false, 
        message: `Se encontraron ${duplicateConduces.length} conduces que ya existen en la base de datos`, 
        errors: [`Error al insertar conduces: Algunos conduces ya existen en la base de datos (error de duplicación)`],
        duplicateConduces
      };
    }
  } else {
    console.log('Forcing import of duplicate conduces...');
  }
  
  // Insert conduces into database
  try {
    const dbConduces = mapConducesToDbFormat(conduces);
    await insertConduces(dbConduces);
    console.log(`Successfully inserted ${conduces.length} conduces into database`);
  } catch (error) {
    console.error('Error inserting conduces into database:', error);
    return { 
      success: false, 
      message: 'Error al guardar conduces en la base de datos', 
      errors: [(error as Error).message]
    };
  }
  
  // Add warnings for invalid rows if any
  if (invalidRows.length > 0) {
    warnings.push(`Se omitieron ${invalidRows.length} filas con datos incompletos o inválidos`);
  }
  
  return { 
    success: true, 
    message: `Se importaron ${conduces.length} conduces exitosamente${warnings.length > 0 ? ' (con advertencias)' : ''}`, 
    conduces: conduces as Conduce[],
    errors: warnings.length > 0 ? warnings : undefined,
    createdClients: createdClients.length > 0 ? createdClients : undefined
  };
}
