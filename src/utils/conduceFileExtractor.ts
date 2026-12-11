import * as XLSX from 'xlsx';
import type { Cliente } from '@/types/cliente';
import type { ExtractedConduceData } from '@/utils/conducePhotoExtractor';
import { encontrarProvinciaPorCiudad } from '@/constants/provinciasCiudades';

export interface ExtractedFileConduceRow {
  sheetName: string;
  rowNumber: number; // 1-based row number in the sheet
  sourceLabel: string;
  extracted: ExtractedConduceData;
}

export interface FileExtractionSummary {
  rows: ExtractedFileConduceRow[];
  sheetsProcessed: number;
  skippedRows: number;
}

type ColumnRole =
  | 'fecha'
  | 'facturaConduce'
  | 'numeroConduce'
  | 'numeroFactura'
  | 'nombreCliente'
  | 'codigoCliente'
  | 'bultos'
  | 'provincia'
  | 'direccion'
  | 'telefono'
  | 'laboratorio';

type ColumnMap = Partial<Record<ColumnRole, number>>;

function normalizeHeader(value: unknown): string {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9/]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanCellString(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value).replace(/\s+/g, ' ').trim();
}

function normalizeDocNumber(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return '';
    return Number.isInteger(value) ? String(value) : String(value).replace(/\.0+$/, '');
  }
  const str = String(value).trim();
  if (!str) return '';
  // Remove trailing .0 from numeric strings and leading zeros if purely numeric
  const withoutTrailingZero = /^\d+\.0+$/.test(str) ? str.replace(/\.0+$/, '') : str;
  return withoutTrailingZero.replace(/^0+(?=\d)/, '');
}

/**
 * Parses Excel serial numbers, JS Date objects, ISO strings (YYYY-MM-DD),
 * and DMY/MDY strings (DD/MM/YYYY) into YYYY-MM-DD without timezone drift.
 */
export function parseSpreadsheetDateToIso(value: unknown): string | null {
  if (value === null || value === undefined || value === '') return null;

  if (typeof value === 'number' && Number.isFinite(value) && value > 20000 && value < 80000) {
    const parsed = XLSX.SSF.parse_date_code(value);
    if (parsed && parsed.y >= 2000 && parsed.m >= 1 && parsed.m <= 12 && parsed.d >= 1 && parsed.d <= 31) {
      return `${parsed.y}-${String(parsed.m).padStart(2, '0')}-${String(parsed.d).padStart(2, '0')}`;
    }
  }

  if (value instanceof Date && !isNaN(value.getTime())) {
    // Use local date parts, compensating for SheetJS occasional 23:59:59 rounding
    const adjusted = new Date(value.getTime() + 60_000);
    const y = adjusted.getUTCFullYear();
    const m = adjusted.getUTCMonth() + 1;
    const d = adjusted.getUTCDate();
    if (y >= 2000 && y <= 2100) {
      return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
  }

  const str = cleanCellString(value);
  if (!str) return null;

  // YYYY-MM-DD or YYYY/MM/DD
  const isoMatch = str.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T\s].*)?$/);
  if (isoMatch) {
    const y = Number(isoMatch[1]);
    const m = Number(isoMatch[2]);
    const d = Number(isoMatch[3]);
    if (y >= 2000 && m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
  }

  // DD/MM/YYYY or DD-MM-YYYY
  const dmyMatch = str.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](20\d{2})$/);
  if (dmyMatch) {
    const first = Number(dmyMatch[1]);
    const second = Number(dmyMatch[2]);
    const y = Number(dmyMatch[3]);
    // Standard in Dominican Republic is DD/MM/YYYY; flip only if month > 12
    const d = second > 12 ? second : first;
    const m = second > 12 ? first : second;
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
  }

  return null;
}

function parseBultosValue(value: unknown): { value: number; detected: boolean } {
  if (value === null || value === undefined || value === '') {
    return { value: 1, detected: false };
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    const rounded = Math.round(value);
    if (rounded >= 1 && rounded <= 9999) {
      return { value: rounded, detected: true };
    }
  }
  const str = cleanCellString(value);
  const match = str.match(/\d+/);
  if (match) {
    const n = parseInt(match[0], 10);
    if (n >= 1 && n <= 9999) {
      return { value: n, detected: true };
    }
  }
  return { value: 1, detected: false };
}

function classifyHeaderCell(normalized: string): ColumnRole | null {
  if (!normalized) return null;

  // Combined Factura / Conduce column
  if (
    (normalized.includes('factura') && normalized.includes('conduce')) ||
    normalized === 'factura/conduce' ||
    normalized === 'conduce/factura'
  ) {
    return 'facturaConduce';
  }

  // Fecha de carga
  if (
    normalized === 'fecha' ||
    normalized.includes('fecha de carga') ||
    normalized.includes('fecha carga') ||
    normalized.includes('f carga') ||
    normalized === 'date'
  ) {
    return 'fecha';
  }

  // Código cliente / RNC (check before nombreCliente so "codigo cliente" matches here)
  if (
    normalized.includes('codigo') ||
    normalized.includes('cod ') ||
    normalized === 'cod' ||
    normalized === 'rnc' ||
    normalized.includes('no cliente') ||
    normalized.includes('numero cliente') ||
    normalized.includes('num cliente')
  ) {
    return 'codigoCliente';
  }

  // Conduce
  if (normalized.includes('conduce')) {
    return 'numeroConduce';
  }

  // Factura
  if (normalized.includes('factura')) {
    return 'numeroFactura';
  }

  // Nombre Cliente / Razón Social / Establecimiento
  if (
    normalized.includes('cliente') ||
    normalized.includes('razon social') ||
    normalized.includes('establecimiento') ||
    normalized.includes('farmacia') ||
    normalized === 'nombre'
  ) {
    return 'nombreCliente';
  }

  // Bultos / Cantidad
  if (
    normalized.includes('bulto') ||
    normalized.includes('cantidad') ||
    normalized.includes('cant') ||
    normalized.includes('caja') ||
    normalized.includes('paquete')
  ) {
    return 'bultos';
  }

  // Provincia / Ciudad / Destino
  if (
    normalized.includes('provincia') ||
    normalized.includes('ciudad') ||
    normalized.includes('destino') ||
    normalized.includes('municipio') ||
    normalized.includes('localidad')
  ) {
    return 'provincia';
  }

  // Dirección
  if (
    normalized.includes('direccion') ||
    normalized.includes('ubicacion') ||
    normalized.includes('domicilio') ||
    normalized === 'dir'
  ) {
    return 'direccion';
  }

  // Teléfono
  if (
    normalized.includes('telefono') ||
    normalized.includes('contacto') ||
    normalized.includes('celular') ||
    normalized.includes('movil') ||
    normalized === 'tel'
  ) {
    return 'telefono';
  }

  // Laboratorio
  if (normalized.includes('laboratorio') || normalized === 'lab') {
    return 'laboratorio';
  }

  return null;
}

/**
 * Detects whether a row is a table header row and returns its column index map.
 */
function detectHeaderRow(row: unknown[]): ColumnMap | null {
  const map: ColumnMap = {};
  let matchCount = 0;

  for (let colIdx = 0; colIdx < row.length; colIdx++) {
    const norm = normalizeHeader(row[colIdx]);
    if (!norm) continue;
    const role = classifyHeaderCell(norm);
    if (role && map[role] === undefined) {
      map[role] = colIdx;
      matchCount++;
    }
  }

  // Must match at least 2 known columns AND include either a document number or client column
  const hasDocCol =
    map.facturaConduce !== undefined ||
    map.numeroConduce !== undefined ||
    map.numeroFactura !== undefined;
  const hasClientCol = map.nombreCliente !== undefined || map.codigoCliente !== undefined;

  if (matchCount >= 2 && (hasDocCol || hasClientCol)) {
    return map;
  }
  return null;
}

function isRowEmpty(row: unknown[]): boolean {
  return row.every((cell) => cleanCellString(cell) === '');
}

function isSummaryOrTotalRow(row: unknown[], colMap: ColumnMap): boolean {
  const nonEmptyCells = row.map((c) => cleanCellString(c)).filter(Boolean);
  if (nonEmptyCells.length === 0) return true;

  const hasTotalMarker = nonEmptyCells.some((cell) =>
    /^(total|sub\s*-?\s*total|gran\s+total|resumen|totales)\s*:?$/i.test(cell) ||
    /^total\s*:/i.test(cell)
  );
  if (!hasTotalMarker) return false;

  // Confirm there is no real client name in the client column
  const clientVal =
    colMap.nombreCliente !== undefined ? cleanCellString(row[colMap.nombreCliente]) : '';
  const docVal =
    colMap.facturaConduce !== undefined
      ? cleanCellString(row[colMap.facturaConduce])
      : colMap.numeroConduce !== undefined
        ? cleanCellString(row[colMap.numeroConduce])
        : '';

  return !clientVal || !docVal;
}

function normalizeLabName(raw: string, fallback?: string): string | null {
  const upper = raw.toUpperCase();
  if (upper.includes('FERSUAZ')) return 'Fersuaz';
  if (upper.includes('TAAPHARM') || upper.includes('TAA PHARM')) return 'Taapharmaceutica';
  if (upper.includes('INNOVACION') || upper.includes('INNOVACIÓN')) return 'Innovacion Quimica';
  if (upper.includes('KRISHPAR')) return 'Krishpar Care Dominicana';
  if (/\bLAM\b/.test(upper)) return 'LAM';
  return fallback || null;
}

/**
 * Extracts conduce rows from a 2D sheet matrix, handling multiple stacked tables,
 * empty spacer rows, TOTAL summary rows, and missing dates inherited from prior rows.
 */
export function extractConducesFromMatrix(
  matrix: unknown[][],
  sheetName: string,
  laboratorioHint?: string
): { rows: ExtractedFileConduceRow[]; skippedRows: number } {
  const rows: ExtractedFileConduceRow[] = [];
  let skippedRows = 0;

  let currentColMap: ColumnMap | null = null;
  let lastValidFechaInBlock: string | null = null;

  for (let rowIdx = 0; rowIdx < matrix.length; rowIdx++) {
    const rawRow = Array.isArray(matrix[rowIdx]) ? matrix[rowIdx] : [];
    if (isRowEmpty(rawRow)) {
      continue;
    }

    // Check if this row starts a new header block (supports repeated tables in one sheet/CSV)
    const detectedHeader = detectHeaderRow(rawRow);
    if (detectedHeader) {
      currentColMap = detectedHeader;
      lastValidFechaInBlock = null;
      continue;
    }

    // If no header has been seen yet, skip preamble/title rows
    if (!currentColMap) {
      skippedRows++;
      continue;
    }

    if (isSummaryOrTotalRow(rawRow, currentColMap)) {
      // Reset block date on TOTAL boundary so next table starts cleanly
      lastValidFechaInBlock = null;
      continue;
    }

    const getCell = (role: ColumnRole): unknown => {
      const idx = currentColMap?.[role];
      return idx !== undefined ? rawRow[idx] : '';
    };

    const rawFecha = getCell('fecha');
    const parsedFecha = parseSpreadsheetDateToIso(rawFecha);
    if (parsedFecha) {
      lastValidFechaInBlock = parsedFecha;
    }
    const effectiveFecha = parsedFecha || lastValidFechaInBlock || null;

    const combinedDoc = normalizeDocNumber(getCell('facturaConduce'));
    const explicitConduce = normalizeDocNumber(getCell('numeroConduce'));
    const explicitFactura = normalizeDocNumber(getCell('numeroFactura'));

    const numeroConduce = explicitConduce || combinedDoc || explicitFactura;
    const numeroFactura = explicitFactura || combinedDoc || explicitConduce;

    const nombreCliente = cleanCellString(getCell('nombreCliente'));
    const codigoCliente = cleanCellString(getCell('codigoCliente'));
    const provincia = cleanCellString(getCell('provincia'));
    const direccion = cleanCellString(getCell('direccion'));
    const telefono = cleanCellString(getCell('telefono'));
    const labRaw = cleanCellString(getCell('laboratorio'));
    const bultosParsed = parseBultosValue(getCell('bultos'));

    // Skip rows that have neither document number nor client name
    if (!numeroConduce && !nombreCliente && !codigoCliente) {
      skippedRows++;
      continue;
    }

    const hits = [
      numeroConduce,
      nombreCliente || codigoCliente,
      provincia,
      direccion,
      bultosParsed.detected ? 'ok' : '',
    ].filter(Boolean).length;

    const confianza: 'alta' | 'media' | 'baja' =
      hits >= 4 ? 'alta' : hits >= 2 ? 'media' : 'baja';

    const extracted: ExtractedConduceData = {
      laboratorio: labRaw ? normalizeLabName(labRaw, laboratorioHint) : laboratorioHint || null,
      numeroConduce,
      numeroFactura,
      cantidadBultos: bultosParsed.value,
      cantidadBultosDetectada: bultosParsed.detected,
      fecha: effectiveFecha,
      establecimiento: nombreCliente,
      cliente: nombreCliente,
      codigoCliente,
      direccion,
      ciudad: provincia,
      telefono,
      confianza,
    };

    const rowNumber = rowIdx + 1;
    rows.push({
      sheetName,
      rowNumber,
      sourceLabel: `${sheetName} · Fila ${rowNumber}`,
      extracted,
    });
  }

  return { rows, skippedRows };
}

/**
 * Extracts conduce records from an uploaded Excel (.xlsx, .xls) or CSV (.csv) file.
 * Reads ALL worksheets and supports multiple header sections per sheet.
 */
export async function extractConducesFromSpreadsheetFile(
  file: File,
  laboratorioHint?: string
): Promise<FileExtractionSummary> {
  const isCsvLike = /\.(csv|tsv|txt)$/i.test(file.name) || file.type === 'text/csv';

  let workbook: XLSX.WorkBook;
  if (isCsvLike) {
    // Decode as UTF-8 text first so Spanish characters (ñ, á, é, etc.) are preserved properly
    const text = await file.text();
    workbook = XLSX.read(text, { type: 'string', raw: true });
  } else {
    const buffer = await file.arrayBuffer();
    workbook = XLSX.read(buffer, { type: 'array', raw: true });
  }

  if (!workbook.SheetNames || workbook.SheetNames.length === 0) {
    throw new Error('El archivo no contiene hojas de datos.');
  }

  const allRows: ExtractedFileConduceRow[] = [];
  let totalSkipped = 0;

  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName];
    if (!sheet) continue;

    const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
      header: 1,
      raw: true,
      defval: '',
      blankrows: true,
    });

    const { rows, skippedRows } = extractConducesFromMatrix(matrix, sheetName, laboratorioHint);
    allRows.push(...rows);
    totalSkipped += skippedRows;
  }

  return {
    rows: allRows,
    sheetsProcessed: workbook.SheetNames.length,
    skippedRows: totalSkipped,
  };
}

// ============================================================================
// Inferencia de Zona (Norte / Sur / Este) según Provincia / Ciudad en RD
// ============================================================================

const SUR_PROVINCES = new Set([
  'AZUA',
  'BAHORUCO',
  'BARAHONA',
  'ELIAS PINA',
  'INDEPENDENCIA',
  'PEDERNALES',
  'PERAVIA',
  'SAN CRISTOBAL',
  'SAN JOSE DE OCOA',
  'SAN JUAN',
  'SAN JUAN DE LA MAGUANA',
]);

const ESTE_PROVINCES = new Set([
  'EL SEIBO',
  'HATO MAYOR',
  'LA ALTAGRACIA',
  'LA ROMANA',
  'MONTE PLATA',
  'SAN PEDRO DE MACORIS',
  'SANTO DOMINGO ESTE',
]);

const NORTE_PROVINCES = new Set([
  'DAJABON',
  'DUARTE',
  'ESPAILLAT',
  'HERMANAS MIRABAL',
  'LA VEGA',
  'MARIA TRINIDAD SANCHEZ',
  'MONSENOR NOUEL',
  'MONTE CRISTI',
  'PUERTO PLATA',
  'SAMANA',
  'SANCHEZ RAMIREZ',
  'SANTIAGO',
  'SANTIAGO RODRIGUEZ',
  'VALVERDE',
]);

function normalizeGeo(str: string): string {
  return (str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function inferZonaFromLocation(
  ciudadOrProvincia?: string,
  clientes?: Cliente[]
): 'Norte' | 'Sur' | 'Este' {
  const norm = normalizeGeo(ciudadOrProvincia || '');
  if (!norm) return 'Norte';

  // 1. Check real clients already registered in the same city/province
  if (Array.isArray(clientes) && clientes.length > 0) {
    const counts: Record<'Norte' | 'Sur' | 'Este', number> = { Norte: 0, Sur: 0, Este: 0 };
    for (const c of clientes) {
      const cNorm = normalizeGeo(c.ciudad || '');
      if (!cNorm) continue;
      if (cNorm === norm || cNorm.includes(norm) || norm.includes(cNorm)) {
        if (c.zona === 'Norte' || c.zona === 'Sur' || c.zona === 'Este') {
          counts[c.zona]++;
        }
      }
    }
    const maxCount = Math.max(counts.Norte, counts.Sur, counts.Este);
    if (maxCount > 0) {
      if (counts.Sur === maxCount) return 'Sur';
      if (counts.Este === maxCount) return 'Este';
      return 'Norte';
    }
  }

  // 2. Direct province/region matching
  if (SUR_PROVINCES.has(norm)) return 'Sur';
  if (ESTE_PROVINCES.has(norm)) return 'Este';
  if (NORTE_PROVINCES.has(norm)) return 'Norte';

  if (norm.includes('SANTO DOMINGO ESTE')) return 'Este';
  if (norm.includes('SANTO DOMINGO') || norm.includes('DISTRITO NACIONAL')) return 'Sur';

  // 3. Resolve city -> province via PROVINCIAS_CIUDADES
  const provincia = encontrarProvinciaPorCiudad(ciudadOrProvincia || '');
  if (provincia) {
    const provNorm = normalizeGeo(provincia);
    if (SUR_PROVINCES.has(provNorm)) return 'Sur';
    if (ESTE_PROVINCES.has(provNorm)) return 'Este';
    if (NORTE_PROVINCES.has(provNorm)) return 'Norte';
  }

  return 'Norte';
}
