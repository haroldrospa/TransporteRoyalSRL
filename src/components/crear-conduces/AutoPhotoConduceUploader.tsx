import React, { useRef, useState, useCallback, useEffect } from 'react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import {
  Camera,
  Upload,
  Sparkles,
  Loader2,
  CheckCircle2,
  AlertTriangle,
  UserPlus,
  ArrowDownToLine,
  X,
  Eye,
  Cpu,
  FileSpreadsheet,
  Image as ImageIcon,
} from 'lucide-react';
import { Cliente } from '@/types/cliente';
import { Conduce } from '@/types/conduces';
import {
  ExtractedConduceData,
  ClientMatchResult,
  extractConduceFromPhoto,
  matchClienteFromExtracted,
  terminateOcrWorker,
} from '@/utils/conducePhotoExtractor';
import { extractConducesFromSpreadsheetFile } from '@/utils/conduceFileExtractor';
import { toast } from '@/hooks/use-toast';

export interface PendingPhotoConduce {
  id: string;
  fileName: string;
  previewUrl: string;
  source?: 'photo' | 'file';
  sourceLabel?: string;
  engine: 'gemini' | 'tesseract' | 'spreadsheet';
  extracted: ExtractedConduceData;
  match: ClientMatchResult;
  reason: 'missing_conduce' | 'client_not_found' | 'missing_address' | 'duplicate' | 'error';
  reasonLabel: string;
}

interface AutoPhotoConduceUploaderProps {
  clientes: Cliente[];
  loadingClientes: boolean;
  selectedLab: string;
  lockedLab: string | null;
  laboratorios?: string[];
  isAdmin?: boolean;
  onLabChange?: (lab: string) => void;
  defaultFechaCarga: string;
  existingConduceNumbers: Set<string>;
  onAutoAddConduce: (
    conduce: Conduce,
    options?: { updateClientAddress?: { clientId: string; address: string } }
  ) => void;
  onPrefillManualForm: (pending: PendingPhotoConduce) => void;
  onRequestCreateClient: (pending: PendingPhotoConduce) => void;
  pendingItems: PendingPhotoConduce[];
  setPendingItems: React.Dispatch<React.SetStateAction<PendingPhotoConduce[]>>;
}

const isCoordinate = (str?: string): boolean => {
  if (!str) return false;
  return /^\s*-?\d+(\.\d+)?\s*,\s*-?\d+(\.\d+)?\s*$/.test(str);
};

const isSpreadsheetFile = (file: File): boolean => {
  const name = file.name.toLowerCase();
  return (
    name.endsWith('.xlsx') ||
    name.endsWith('.xls') ||
    name.endsWith('.csv') ||
    name.endsWith('.tsv') ||
    file.type === 'text/csv' ||
    file.type === 'application/vnd.ms-excel' ||
    file.type === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  );
};

export function resolveClientAddress(client: Cliente, extractedAddress?: string): {
  address: string;
  shouldPersistToClient: boolean;
} {
  if (client.direccion?.trim()) {
    return { address: client.direccion.trim(), shouldPersistToClient: false };
  }
  if (client.ubicacion && !isCoordinate(client.ubicacion)) {
    return { address: client.ubicacion.trim(), shouldPersistToClient: false };
  }
  if (extractedAddress?.trim()) {
    return { address: extractedAddress.trim(), shouldPersistToClient: true };
  }
  return { address: '', shouldPersistToClient: false };
}

export function buildConduceFromMatch(params: {
  extracted: ExtractedConduceData;
  client: Cliente;
  address: string;
  selectedLab: string;
  lockedLab: string | null;
  defaultFechaCarga: string;
}): Conduce {
  const { extracted, client, address, selectedLab, lockedLab, defaultFechaCarga } = params;
  const numConduce = (extracted.numeroConduce || extracted.numeroFactura || '')
    .trim()
    .replace(/^0+(?=\d)/, '');
  const numFactura = (extracted.numeroFactura || numConduce)
    .trim()
    .replace(/^0+(?=\d)/, '');
  const fecha = extracted.fecha || defaultFechaCarga;
  const lab = lockedLab || extracted.laboratorio || selectedLab || 'Fersuaz';
  const region: Conduce['region'] =
    client.zona === 'Sur' ? 'Sur' : client.zona === 'Este' ? 'Este' : 'Norte';

  return {
    id: Math.random().toString(36).slice(2, 11),
    numeroConduce: numConduce,
    numeroFactura: numFactura,
    numeroCliente: client.numeroCliente,
    razonSocial: client.razonSocial,
    ciudad: client.ciudad || extracted.ciudad || '',
    ubicacion: address,
    cantidadBultos: Math.max(1, Number(extracted.cantidadBultos) || 1),
    laboratorio: lab,
    region,
    estado: 'Pendiente',
    fechaCarga: fecha,
    fechaEntrega: fecha,
    ruta: client.ruta || '0',
  };
}

export const AutoPhotoConduceUploader: React.FC<AutoPhotoConduceUploaderProps> = ({
  clientes,
  loadingClientes,
  selectedLab,
  lockedLab,
  laboratorios = ['Fersuaz', 'Taapharmaceutica', 'Innovacion Quimica', 'Krishpar Care Dominicana', 'LAM'],
  isAdmin = false,
  onLabChange,
  defaultFechaCarga,
  existingConduceNumbers,
  onAutoAddConduce,
  onPrefillManualForm,
  onRequestCreateClient,
  pendingItems,
  setPendingItems,
}) => {
  const photoInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const spreadsheetInputRef = useRef<HTMLInputElement>(null);

  const [uploadMode, setUploadMode] = useState<'photo' | 'file'>('photo');
  const [isDragging, setIsDragging] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [processingKind, setProcessingKind] = useState<'photo' | 'file'>('photo');
  const [progressIndex, setProgressIndex] = useState(0);
  const [progressTotal, setProgressTotal] = useState(0);
  const [currentFileName, setCurrentFileName] = useState('');
  const [autoAddedCount, setAutoAddedCount] = useState(0);
  const [lastEngine, setLastEngine] = useState<'gemini' | 'tesseract' | 'spreadsheet' | null>(null);
  const [geminiMissingKey, setGeminiMissingKey] = useState(false);
  const [previewModalItem, setPreviewModalItem] = useState<PendingPhotoConduce | null>(null);

  useEffect(() => {
    return () => {
      terminateOcrWorker();
    };
  }, []);

  const evaluateAndDispatchExtracted = useCallback(
    (params: {
      extracted: ExtractedConduceData;
      fileName: string;
      previewUrl: string;
      source: 'photo' | 'file';
      sourceLabel?: string;
      engine: 'gemini' | 'tesseract' | 'spreadsheet';
      uniqueKey: string;
      seenNumbers: Set<string>;
      newPending: PendingPhotoConduce[];
    }): 'added' | 'pending' => {
      const {
        extracted,
        fileName,
        previewUrl,
        source,
        sourceLabel,
        engine,
        uniqueKey,
        seenNumbers,
        newPending,
      } = params;

      const match = matchClienteFromExtracted(extracted, clientes);
      const numConduce = (extracted.numeroConduce || extracted.numeroFactura || '').trim();

      if (!numConduce) {
        newPending.push({
          id: `pend-${Date.now()}-${uniqueKey}`,
          fileName,
          previewUrl,
          source,
          sourceLabel,
          engine,
          extracted,
          match,
          reason: 'missing_conduce',
          reasonLabel: 'Falta No. Conduce',
        });
        return 'pending';
      }

      if (seenNumbers.has(numConduce)) {
        newPending.push({
          id: `pend-${Date.now()}-${uniqueKey}`,
          fileName,
          previewUrl,
          source,
          sourceLabel,
          engine,
          extracted,
          match,
          reason: 'duplicate',
          reasonLabel: `Duplicado (${numConduce})`,
        });
        return 'pending';
      }

      if (!match.cliente) {
        newPending.push({
          id: `pend-${Date.now()}-${uniqueKey}`,
          fileName,
          previewUrl,
          source,
          sourceLabel,
          engine,
          extracted,
          match,
          reason: 'client_not_found',
          reasonLabel: 'Cliente no encontrado',
        });
        return 'pending';
      }

      const { address, shouldPersistToClient } = resolveClientAddress(
        match.cliente,
        extracted.direccion
      );

      if (!address) {
        newPending.push({
          id: `pend-${Date.now()}-${uniqueKey}`,
          fileName,
          previewUrl,
          source,
          sourceLabel,
          engine,
          extracted,
          match,
          reason: 'missing_address',
          reasonLabel: 'Falta dirección del cliente',
        });
        return 'pending';
      }

      const conduce = buildConduceFromMatch({
        extracted,
        client: match.cliente,
        address,
        selectedLab,
        lockedLab,
        defaultFechaCarga,
      });

      seenNumbers.add(numConduce);
      onAutoAddConduce(conduce, {
        updateClientAddress: shouldPersistToClient
          ? { clientId: match.cliente.id, address }
          : undefined,
      });
      return 'added';
    },
    [clientes, defaultFechaCarga, lockedLab, onAutoAddConduce, selectedLab]
  );

  const processPhotoFiles = useCallback(
    async (files: File[]) => {
      setIsProcessing(true);
      setProcessingKind('photo');
      setProgressTotal(files.length);
      setProgressIndex(0);

      const seenNumbers = new Set(existingConduceNumbers);
      let addedInBatch = 0;
      let pendingInBatch = 0;
      let usedEngine: 'gemini' | 'tesseract' | null = null;
      let sawMissingKey = false;
      const newPending: PendingPhotoConduce[] = [];

      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        setProgressIndex(i + 1);
        setCurrentFileName(file.name);

        try {
          const result = await extractConduceFromPhoto(file, lockedLab || selectedLab);
          usedEngine = result.engine;
          if (result.fallbackReason === 'GEMINI_KEY_MISSING') {
            sawMissingKey = true;
          }

          const status = evaluateAndDispatchExtracted({
            extracted: result.data,
            fileName: file.name,
            previewUrl: result.previewUrl,
            source: 'photo',
            engine: result.engine,
            uniqueKey: `p-${i}`,
            seenNumbers,
            newPending,
          });

          if (status === 'added') addedInBatch++;
          else pendingInBatch++;
        } catch (err) {
          console.error(`Error procesando foto ${file.name}:`, err);
          pendingInBatch++;
          newPending.push({
            id: `pend-${Date.now()}-err-${i}`,
            fileName: file.name,
            previewUrl: '',
            source: 'photo',
            engine: 'tesseract',
            extracted: {
              laboratorio: lockedLab || selectedLab || null,
              numeroConduce: '',
              numeroFactura: '',
              cantidadBultos: 1,
              cantidadBultosDetectada: false,
              fecha: null,
              establecimiento: '',
              cliente: '',
              codigoCliente: '',
              direccion: '',
              ciudad: '',
              telefono: '',
              confianza: 'baja',
            },
            match: { cliente: null, score: 0, matchedBy: 'none', candidates: [] },
            reason: 'error',
            reasonLabel: 'No se pudo leer la imagen',
          });
        }
      }

      if (newPending.length > 0) {
        setPendingItems((prev) => [...newPending, ...prev]);
      }
      if (addedInBatch > 0) {
        setAutoAddedCount((prev) => prev + addedInBatch);
      }
      if (usedEngine) setLastEngine(usedEngine);
      if (sawMissingKey) setGeminiMissingKey(true);

      setIsProcessing(false);
      setCurrentFileName('');

      if (addedInBatch > 0 && pendingInBatch === 0) {
        toast({
          title: `${addedInBatch} conduce${addedInBatch > 1 ? 's' : ''} agregado${addedInBatch > 1 ? 's' : ''}`,
          description: 'Todos los conduces fueron leídos y añadidos automáticamente al listado.',
        });
      } else if (addedInBatch > 0 && pendingInBatch > 0) {
        toast({
          title: `${addedInBatch} agregado${addedInBatch > 1 ? 's' : ''}, ${pendingInBatch} por revisar`,
          description: 'Revisa los pendientes debajo para completarlos.',
        });
      } else if (pendingInBatch > 0) {
        toast({
          title: `${pendingInBatch} foto${pendingInBatch > 1 ? 's' : ''} requiere${pendingInBatch > 1 ? 'n' : ''} revisión`,
          description: 'Usa las sugerencias o carga los datos al formulario en un clic.',
        });
      }
    },
    [
      evaluateAndDispatchExtracted,
      existingConduceNumbers,
      lockedLab,
      selectedLab,
      setPendingItems,
    ]
  );

  const processSpreadsheetFiles = useCallback(
    async (files: File[]) => {
      setIsProcessing(true);
      setProcessingKind('file');
      setProgressTotal(files.length);
      setProgressIndex(0);

      const seenNumbers = new Set(existingConduceNumbers);
      let addedInBatch = 0;
      let pendingInBatch = 0;
      let totalRowsFound = 0;
      const newPending: PendingPhotoConduce[] = [];

      for (let fIdx = 0; fIdx < files.length; fIdx++) {
        const file = files[fIdx];
        setProgressIndex(fIdx + 1);
        setCurrentFileName(file.name);

        try {
          const summary = await extractConducesFromSpreadsheetFile(file, lockedLab || selectedLab);
          totalRowsFound += summary.rows.length;

          for (let rIdx = 0; rIdx < summary.rows.length; rIdx++) {
            const rowItem = summary.rows[rIdx];
            const status = evaluateAndDispatchExtracted({
              extracted: rowItem.extracted,
              fileName: file.name,
              previewUrl: '',
              source: 'file',
              sourceLabel: rowItem.sourceLabel,
              engine: 'spreadsheet',
              uniqueKey: `f-${fIdx}-${rIdx}`,
              seenNumbers,
              newPending,
            });
            if (status === 'added') addedInBatch++;
            else pendingInBatch++;
          }
        } catch (err) {
          console.error(`Error procesando archivo ${file.name}:`, err);
          toast({
            title: `Error al leer ${file.name}`,
            description:
              err instanceof Error
                ? err.message
                : 'No se pudo leer el archivo Excel/CSV. Verifica el formato.',
            variant: 'destructive',
          });
        }
      }

      if (newPending.length > 0) {
        setPendingItems((prev) => [...newPending, ...prev]);
      }
      if (addedInBatch > 0) {
        setAutoAddedCount((prev) => prev + addedInBatch);
      }
      if (totalRowsFound > 0) {
        setLastEngine('spreadsheet');
      }

      setIsProcessing(false);
      setCurrentFileName('');

      if (totalRowsFound === 0) {
        toast({
          title: 'No se detectaron conduces en el archivo',
          description:
            'Verifica que el archivo tenga encabezados como Factura / Conduce, Nombre Cliente y Bultos.',
          variant: 'destructive',
        });
      } else if (addedInBatch > 0 && pendingInBatch === 0) {
        toast({
          title: `${addedInBatch} conduce${addedInBatch > 1 ? 's' : ''} importado${addedInBatch > 1 ? 's' : ''}`,
          description: 'Todos los registros del archivo fueron agregados automáticamente al listado.',
        });
      } else if (addedInBatch > 0 && pendingInBatch > 0) {
        toast({
          title: `${addedInBatch} agregado${addedInBatch > 1 ? 's' : ''}, ${pendingInBatch} por revisar`,
          description:
            'Asigna un cliente sugerido o crea los clientes nuevos en un clic desde la lista de pendientes.',
        });
      } else if (pendingInBatch > 0) {
        toast({
          title: `${pendingInBatch} registro${pendingInBatch > 1 ? 's' : ''} extraído${pendingInBatch > 1 ? 's' : ''} por revisar`,
          description:
            'Usa las sugerencias de cliente o haz clic en "Crear cliente" para completarlos.',
        });
      }
    },
    [
      evaluateAndDispatchExtracted,
      existingConduceNumbers,
      lockedLab,
      selectedLab,
      setPendingItems,
    ]
  );

  const processIncomingFiles = useCallback(
    async (fileList: FileList | File[]) => {
      const all = Array.from(fileList);
      const spreadsheets = all.filter(isSpreadsheetFile);
      const images = all.filter((f) => f.type.startsWith('image/'));

      if (spreadsheets.length === 0 && images.length === 0) {
        toast({
          title: 'Archivo no compatible',
          description:
            'Sube fotos (JPG, PNG, WEBP) o archivos de Excel / CSV (.xlsx, .xls, .csv).',
          variant: 'destructive',
        });
        return;
      }

      if (spreadsheets.length > 0) {
        setUploadMode('file');
        await processSpreadsheetFiles(spreadsheets);
      }
      if (images.length > 0) {
        if (spreadsheets.length === 0) setUploadMode('photo');
        await processPhotoFiles(images);
      }
    },
    [processPhotoFiles, processSpreadsheetFiles]
  );

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      processIncomingFiles(e.target.files);
      e.target.value = '';
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    if (isProcessing || loadingClientes) return;
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      processIncomingFiles(e.dataTransfer.files);
    }
  };

  const handleAssignCandidate = (item: PendingPhotoConduce, candidate: Cliente) => {
    const numConduce = (item.extracted.numeroConduce || item.extracted.numeroFactura || '').trim();
    if (!numConduce) {
      onPrefillManualForm({
        ...item,
        match: { ...item.match, cliente: candidate },
      });
      return;
    }

    if (existingConduceNumbers.has(numConduce)) {
      toast({
        title: 'Conduce duplicado',
        description: `El conduce ${numConduce} ya está en el lote actual.`,
        variant: 'destructive',
      });
      return;
    }

    const { address, shouldPersistToClient } = resolveClientAddress(
      candidate,
      item.extracted.direccion
    );

    if (!address) {
      onPrefillManualForm({
        ...item,
        match: { ...item.match, cliente: candidate },
      });
      toast({
        title: 'Dirección requerida',
        description: 'Cargamos el cliente al formulario; completa su dirección para agregarlo.',
      });
      return;
    }

    const conduce = buildConduceFromMatch({
      extracted: item.extracted,
      client: candidate,
      address,
      selectedLab,
      lockedLab,
      defaultFechaCarga,
    });

    onAutoAddConduce(conduce, {
      updateClientAddress: shouldPersistToClient
        ? { clientId: candidate.id, address }
        : undefined,
    });

    setPendingItems((prev) => prev.filter((p) => p.id !== item.id));
    setAutoAddedCount((prev) => prev + 1);

    toast({
      title: 'Conduce agregado',
      description: `${conduce.numeroConduce} (${candidate.razonSocial}) añadido al listado.`,
    });
  };

  const handleDismissPending = (id: string) => {
    setPendingItems((prev) => prev.filter((p) => p.id !== id));
  };

  const progressPct = progressTotal > 0 ? Math.round((progressIndex / progressTotal) * 100) : 0;

  return (
    <>
      <Card className="border-royal-blue/25 shadow-md overflow-hidden">
        <CardHeader className="pb-3 border-b bg-royal-blue/[0.03]">
          <div className="flex items-center justify-between gap-2">
            <CardTitle className="text-sm font-semibold text-royal-blue dark:text-white uppercase tracking-wider flex items-center gap-1.5">
              <Sparkles className="h-4 w-4 text-royal-blue dark:text-royal-yellow" />
              Subida Automática
            </CardTitle>
            {lastEngine && (
              <Badge
                variant="outline"
                className={
                  lastEngine === 'spreadsheet'
                    ? 'text-[10px] border-royal-blue/40 bg-royal-blue/10 text-royal-blue dark:text-blue-300'
                    : lastEngine === 'gemini'
                      ? 'text-[10px] border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                      : 'text-[10px] border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                }
              >
                {lastEngine === 'spreadsheet' ? (
                  <span className="flex items-center gap-1">
                    <FileSpreadsheet className="h-2.5 w-2.5" /> Excel / CSV
                  </span>
                ) : lastEngine === 'gemini' ? (
                  <span className="flex items-center gap-1">
                    <Sparkles className="h-2.5 w-2.5" /> IA Gemini
                  </span>
                ) : (
                  <span className="flex items-center gap-1">
                    <Cpu className="h-2.5 w-2.5" /> OCR Local
                  </span>
                )}
              </Badge>
            )}
          </div>
          <CardDescription className="text-xs">
            Sube fotos de conduces o un archivo Excel/CSV y se agregarán automáticamente al listado.
          </CardDescription>

          {/* Laboratorio Destinatario Selector right inside Auto Uploader */}
          {onLabChange && (
            <div className="pt-2 space-y-1">
              <Label htmlFor="auto-lab-select" className="text-[11px] font-semibold text-muted-foreground">
                Laboratorio Destinatario
              </Label>
              <Select
                value={selectedLab}
                onValueChange={onLabChange}
                disabled={!isAdmin || isProcessing}
              >
                <SelectTrigger
                  id="auto-lab-select"
                  className={`h-8 text-xs font-semibold bg-background ${
                    !isAdmin ? 'opacity-80 cursor-not-allowed bg-muted' : ''
                  }`}
                >
                  <SelectValue placeholder="Seleccione laboratorio" />
                </SelectTrigger>
                <SelectContent>
                  {laboratorios.map((lab) => (
                    <SelectItem key={lab} value={lab} className="text-xs">
                      {lab}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          {/* Mode Toggle: Fotos vs Excel / CSV */}
          <div className="grid grid-cols-2 gap-1.5 pt-2">
            <button
              type="button"
              onClick={() => setUploadMode('photo')}
              disabled={isProcessing}
              className={`flex items-center justify-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-semibold transition-all cursor-pointer border ${
                uploadMode === 'photo'
                  ? 'bg-royal-blue text-white border-royal-blue shadow-sm'
                  : 'bg-background text-muted-foreground border-border hover:text-foreground hover:bg-muted/50'
              }`}
            >
              <ImageIcon className="h-3.5 w-3.5" />
              Fotos
            </button>
            <button
              type="button"
              onClick={() => setUploadMode('file')}
              disabled={isProcessing}
              className={`flex items-center justify-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-semibold transition-all cursor-pointer border ${
                uploadMode === 'file'
                  ? 'bg-royal-blue text-white border-royal-blue shadow-sm'
                  : 'bg-background text-muted-foreground border-border hover:text-foreground hover:bg-muted/50'
              }`}
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              Excel / CSV
            </button>
          </div>
        </CardHeader>

        <CardContent className="pt-4 space-y-3">
          {/* Hidden Inputs */}
          <input
            ref={photoInputRef}
            type="file"
            accept="image/*"
            multiple
            className="hidden"
            onChange={handleFileChange}
            disabled={isProcessing || loadingClientes}
          />
          <input
            ref={cameraInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            onChange={handleFileChange}
            disabled={isProcessing || loadingClientes}
          />
          <input
            ref={spreadsheetInputRef}
            type="file"
            accept=".xlsx,.xls,.csv,.tsv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv"
            multiple
            className="hidden"
            onChange={handleFileChange}
            disabled={isProcessing || loadingClientes}
          />

          {/* Dropzone (accepts both photos and Excel/CSV on drag & drop) */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              if (!isProcessing && !loadingClientes) setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={handleDrop}
            onClick={() => {
              if (isProcessing || loadingClientes) return;
              if (uploadMode === 'file') {
                spreadsheetInputRef.current?.click();
              } else {
                photoInputRef.current?.click();
              }
            }}
            className={`rounded-lg border-2 border-dashed p-4 text-center transition-all cursor-pointer ${
              isDragging
                ? 'border-royal-blue bg-royal-blue/10 scale-[1.01]'
                : 'border-border hover:border-royal-blue/60 hover:bg-muted/40'
            } ${isProcessing || loadingClientes ? 'opacity-70 cursor-not-allowed' : ''}`}
          >
            {isProcessing ? (
              <div className="space-y-2 py-1">
                <div className="flex items-center justify-center gap-2 text-xs font-semibold text-royal-blue">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>
                    {processingKind === 'file'
                      ? `Leyendo archivo ${progressIndex} de ${progressTotal}...`
                      : `Procesando foto ${progressIndex} de ${progressTotal}...`}
                  </span>
                </div>
                <Progress value={progressPct} className="h-2" />
                {currentFileName && (
                  <p className="text-[11px] text-muted-foreground truncate px-2">
                    {currentFileName}
                  </p>
                )}
              </div>
            ) : uploadMode === 'file' ? (
              <div className="space-y-2">
                <div className="mx-auto flex h-9 w-9 items-center justify-center rounded-full bg-emerald-600/10 text-emerald-700 dark:text-emerald-400">
                  <FileSpreadsheet className="h-4 w-4" />
                </div>
                <div>
                  <p className="text-xs font-semibold">
                    {loadingClientes
                      ? 'Cargando catálogo de clientes...'
                      : 'Arrastra tu archivo Excel o CSV aquí o haz clic'}
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    Formatos .xlsx, .xls y .csv (soporta varias hojas y tablas)
                  </p>
                </div>
              </div>
            ) : (
              <div className="space-y-2">
                <div className="mx-auto flex h-9 w-9 items-center justify-center rounded-full bg-royal-blue/10 text-royal-blue">
                  <Upload className="h-4 w-4" />
                </div>
                <div>
                  <p className="text-xs font-semibold">
                    {loadingClientes
                      ? 'Cargando catálogo de clientes...'
                      : 'Arrastra fotos aquí o haz clic para seleccionar'}
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    Puedes elegir múltiples fotos a la vez (Fersuaz y otros labs)
                  </p>
                </div>
              </div>
            )}
          </div>

          {/* Action Buttons */}
          {uploadMode === 'file' ? (
            <div className="space-y-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isProcessing || loadingClientes}
                onClick={() => spreadsheetInputRef.current?.click()}
                className="w-full text-xs font-semibold border-emerald-600/40 text-emerald-700 hover:bg-emerald-50 dark:text-emerald-300 dark:hover:bg-emerald-950/40"
              >
                <FileSpreadsheet className="h-3.5 w-3.5 mr-1.5" />
                Seleccionar archivo Excel / CSV
              </Button>
              <p className="text-[10px] text-muted-foreground leading-relaxed text-center">
                Columnas detectadas: Fecha de carga, Factura / Conduce, Nombre Cliente, Bultos,
                Provincia, Dirección y Teléfono.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isProcessing || loadingClientes}
                onClick={() => photoInputRef.current?.click()}
                className="text-xs font-semibold"
              >
                <Upload className="h-3.5 w-3.5 mr-1.5" />
                Subir fotos
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isProcessing || loadingClientes}
                onClick={() => cameraInputRef.current?.click()}
                className="text-xs font-semibold"
              >
                <Camera className="h-3.5 w-3.5 mr-1.5" />
                Tomar foto
              </Button>
            </div>
          )}

          {/* Session counters */}
          {(autoAddedCount > 0 || pendingItems.length > 0) && (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              {autoAddedCount > 0 && (
                <Badge className="bg-green-600/15 text-green-700 dark:text-green-300 border border-green-600/30 text-[11px] font-semibold">
                  <CheckCircle2 className="h-3 w-3 mr-1" />
                  {autoAddedCount} agregado{autoAddedCount > 1 ? 's' : ''} automáticamente
                </Badge>
              )}
              {pendingItems.length > 0 && (
                <Badge className="bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-500/30 text-[11px] font-semibold">
                  <AlertTriangle className="h-3 w-3 mr-1" />
                  {pendingItems.length} por revisar
                </Badge>
              )}
            </div>
          )}

          {/* Optional tip if Gemini key not yet configured */}
          {geminiMissingKey && uploadMode === 'photo' && (
            <div className="rounded-md bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/50 p-2.5 text-[11px] text-amber-900 dark:text-amber-200 leading-snug">
              <span className="font-bold">Modo OCR local activo:</span> agrega{' '}
              <code className="px-1 py-0.5 rounded bg-amber-100 dark:bg-amber-900/60 font-mono text-[10px]">
                GEMINI_API_KEY
              </code>{' '}
              en <code className="font-mono text-[10px]">.env.local</code> (o Vercel) para activar lectura de alta precisión con IA Gemini Vision.
            </div>
          )}

          {/* Pending review queue */}
          {pendingItems.length > 0 && (
            <div className="space-y-2.5 pt-2 border-t">
              <div className="flex items-center justify-between">
                <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                  Pendientes de completar ({pendingItems.length})
                </p>
                <button
                  type="button"
                  onClick={() => setPendingItems([])}
                  className="text-[10px] text-muted-foreground hover:text-foreground underline cursor-pointer bg-transparent border-none"
                >
                  Limpiar lista
                </button>
              </div>

              <div className="space-y-2 max-h-[340px] overflow-y-auto pr-0.5">
                {pendingItems.map((item) => (
                  <div
                    key={item.id}
                    className="rounded-lg border border-amber-500/35 bg-amber-50/40 dark:bg-amber-950/15 p-2.5 space-y-2 text-xs"
                  >
                    <div className="flex items-start gap-2.5">
                      {item.previewUrl ? (
                        <button
                          type="button"
                          onClick={() => setPreviewModalItem(item)}
                          className="relative group h-12 w-12 shrink-0 rounded overflow-hidden border bg-muted cursor-pointer p-0"
                          title="Ver foto"
                        >
                          <img
                            src={item.previewUrl}
                            alt={item.fileName}
                            className="h-full w-full object-cover"
                          />
                          <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                            <Eye className="h-3.5 w-3.5 text-white" />
                          </div>
                        </button>
                      ) : item.source === 'file' ? (
                        <div
                          className="h-10 w-10 shrink-0 rounded border border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 flex items-center justify-center"
                          title={item.sourceLabel || item.fileName}
                        >
                          <FileSpreadsheet className="h-4 w-4" />
                        </div>
                      ) : null}

                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center justify-between gap-1">
                          <div className="flex flex-wrap items-center gap-1 min-w-0">
                            <Badge
                              variant="outline"
                              className="text-[10px] border-amber-500/50 bg-amber-500/10 text-amber-800 dark:text-amber-300 font-semibold"
                            >
                              {item.reasonLabel}
                            </Badge>
                            {item.sourceLabel && (
                              <span className="text-[10px] text-muted-foreground truncate">
                                {item.sourceLabel}
                              </span>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() => handleDismissPending(item.id)}
                            className="text-muted-foreground hover:text-destructive p-0.5 cursor-pointer bg-transparent border-none shrink-0"
                            title="Descartar"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>

                        <p className="font-bold text-[11px] truncate">
                          {item.extracted.establecimiento ||
                            item.extracted.cliente ||
                            item.fileName}
                        </p>

                        <div className="flex flex-wrap gap-x-2.5 gap-y-0.5 text-[10px] text-muted-foreground">
                          <span>
                            Conduce:{' '}
                            <strong className="text-foreground">
                              {item.extracted.numeroConduce || '—'}
                            </strong>
                          </span>
                          <span>
                            Bultos:{' '}
                            <strong className="text-foreground">
                              {item.extracted.cantidadBultos}
                            </strong>
                          </span>
                          {item.extracted.ciudad && (
                            <span>
                              Ciudad/Prov:{' '}
                              <strong className="text-foreground">{item.extracted.ciudad}</strong>
                            </span>
                          )}
                          {item.extracted.fecha && (
                            <span>
                              Fecha:{' '}
                              <strong className="text-foreground">{item.extracted.fecha}</strong>
                            </span>
                          )}
                          {item.extracted.telefono && (
                            <span>
                              Tel:{' '}
                              <strong className="text-foreground">{item.extracted.telefono}</strong>
                            </span>
                          )}
                        </div>

                        {item.extracted.direccion && (
                          <p className="text-[10px] text-muted-foreground line-clamp-2 leading-snug">
                            Dir: <span className="text-foreground">{item.extracted.direccion}</span>
                          </p>
                        )}
                      </div>
                    </div>

                    {/* 1-click candidate suggestions */}
                    {item.reason === 'client_not_found' && item.match.candidates.length > 0 && (
                      <div className="space-y-1">
                        <p className="text-[10px] font-semibold text-muted-foreground">
                          Posibles coincidencias (clic para agregar):
                        </p>
                        <div className="flex flex-col gap-1">
                          {item.match.candidates.map(({ cliente, score }) => (
                            <button
                              key={cliente.id}
                              type="button"
                              onClick={() => handleAssignCandidate(item, cliente)}
                              className="w-full text-left px-2 py-1.5 rounded border bg-background hover:bg-royal-blue/10 hover:border-royal-blue/50 transition-colors flex items-center justify-between gap-2 cursor-pointer"
                            >
                              <span className="truncate font-semibold text-[11px]">
                                {cliente.razonSocial}{' '}
                                <span className="font-normal text-muted-foreground">
                                  ({cliente.ciudad})
                                </span>
                              </span>
                              <span className="text-[10px] font-bold text-royal-blue shrink-0">
                                {Math.round(score * 100)}%
                              </span>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Action buttons */}
                    <div className="flex flex-wrap gap-1.5 pt-0.5">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-7 text-[11px] px-2.5 flex-1"
                        onClick={() => onPrefillManualForm(item)}
                      >
                        <ArrowDownToLine className="h-3 w-3 mr-1" />
                        Cargar al formulario
                      </Button>

                      {item.reason === 'client_not_found' && (
                        <Button
                          type="button"
                          size="sm"
                          className="h-7 text-[11px] px-2.5 bg-royal-blue hover:bg-royal-blue/90 text-white flex-1"
                          onClick={() => onRequestCreateClient(item)}
                        >
                          <UserPlus className="h-3 w-3 mr-1" />
                          Crear cliente
                        </Button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Lightbox preview dialog */}
      <Dialog open={Boolean(previewModalItem)} onOpenChange={() => setPreviewModalItem(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="text-sm font-bold truncate">
              {previewModalItem?.fileName || 'Vista previa del conduce'}
            </DialogTitle>
          </DialogHeader>
          {previewModalItem?.previewUrl && (
            <div className="space-y-3">
              <img
                src={previewModalItem.previewUrl}
                alt={previewModalItem.fileName}
                className="w-full max-h-[65vh] object-contain rounded-md border bg-muted"
              />
              <div className="grid grid-cols-2 gap-2 text-xs bg-muted/40 p-2.5 rounded-md">
                <div>
                  <span className="text-muted-foreground">Establecimiento:</span>{' '}
                  <strong>{previewModalItem.extracted.establecimiento || '—'}</strong>
                </div>
                <div>
                  <span className="text-muted-foreground">Cliente:</span>{' '}
                  <strong>{previewModalItem.extracted.cliente || '—'}</strong>
                </div>
                <div>
                  <span className="text-muted-foreground">No. Conduce:</span>{' '}
                  <strong>{previewModalItem.extracted.numeroConduce || '—'}</strong>
                </div>
                <div>
                  <span className="text-muted-foreground">No. Factura:</span>{' '}
                  <strong>{previewModalItem.extracted.numeroFactura || '—'}</strong>
                </div>
                <div>
                  <span className="text-muted-foreground">Bultos:</span>{' '}
                  <strong>{previewModalItem.extracted.cantidadBultos}</strong>
                </div>
                <div>
                  <span className="text-muted-foreground">Ciudad:</span>{' '}
                  <strong>{previewModalItem.extracted.ciudad || '—'}</strong>
                </div>
                <div className="col-span-2">
                  <span className="text-muted-foreground">Dirección:</span>{' '}
                  <strong>{previewModalItem.extracted.direccion || '—'}</strong>
                </div>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
};
