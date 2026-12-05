import React, { useRef, useState, useCallback, useEffect } from 'react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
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
import { toast } from '@/hooks/use-toast';

export interface PendingPhotoConduce {
  id: string;
  fileName: string;
  previewUrl: string;
  engine: 'gemini' | 'tesseract';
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
  defaultFechaCarga,
  existingConduceNumbers,
  onAutoAddConduce,
  onPrefillManualForm,
  onRequestCreateClient,
  pendingItems,
  setPendingItems,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);

  const [isDragging, setIsDragging] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [progressIndex, setProgressIndex] = useState(0);
  const [progressTotal, setProgressTotal] = useState(0);
  const [currentFileName, setCurrentFileName] = useState('');
  const [autoAddedCount, setAutoAddedCount] = useState(0);
  const [lastEngine, setLastEngine] = useState<'gemini' | 'tesseract' | null>(null);
  const [geminiMissingKey, setGeminiMissingKey] = useState(false);
  const [previewModalItem, setPreviewModalItem] = useState<PendingPhotoConduce | null>(null);

  useEffect(() => {
    return () => {
      terminateOcrWorker();
    };
  }, []);

  const processFiles = useCallback(
    async (fileList: FileList | File[]) => {
      const files = Array.from(fileList).filter((f) => f.type.startsWith('image/'));
      if (files.length === 0) {
        toast({
          title: 'Sin imágenes válidas',
          description: 'Selecciona una o varias fotos de conduces (JPG, PNG, WEBP).',
          variant: 'destructive',
        });
        return;
      }

      setIsProcessing(true);
      setProgressTotal(files.length);
      setProgressIndex(0);

      // Copia local de números existentes para evitar duplicados dentro del mismo lote de fotos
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

          const extracted = result.data;
          const match = matchClienteFromExtracted(extracted, clientes);
          const numConduce = (extracted.numeroConduce || extracted.numeroFactura || '').trim();

          if (!numConduce) {
            pendingInBatch++;
            newPending.push({
              id: `pend-${Date.now()}-${i}`,
              fileName: file.name,
              previewUrl: result.previewUrl,
              engine: result.engine,
              extracted,
              match,
              reason: 'missing_conduce',
              reasonLabel: 'Falta No. Conduce',
            });
            continue;
          }

          if (seenNumbers.has(numConduce)) {
            pendingInBatch++;
            newPending.push({
              id: `pend-${Date.now()}-${i}`,
              fileName: file.name,
              previewUrl: result.previewUrl,
              engine: result.engine,
              extracted,
              match,
              reason: 'duplicate',
              reasonLabel: `Duplicado (${numConduce})`,
            });
            continue;
          }

          if (!match.cliente) {
            pendingInBatch++;
            newPending.push({
              id: `pend-${Date.now()}-${i}`,
              fileName: file.name,
              previewUrl: result.previewUrl,
              engine: result.engine,
              extracted,
              match,
              reason: 'client_not_found',
              reasonLabel: 'Cliente no encontrado',
            });
            continue;
          }

          const { address, shouldPersistToClient } = resolveClientAddress(
            match.cliente,
            extracted.direccion
          );

          if (!address) {
            pendingInBatch++;
            newPending.push({
              id: `pend-${Date.now()}-${i}`,
              fileName: file.name,
              previewUrl: result.previewUrl,
              engine: result.engine,
              extracted,
              match,
              reason: 'missing_address',
              reasonLabel: 'Falta dirección del cliente',
            });
            continue;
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
          addedInBatch++;
          onAutoAddConduce(conduce, {
            updateClientAddress: shouldPersistToClient
              ? { clientId: match.cliente.id, address }
              : undefined,
          });
        } catch (err) {
          console.error(`Error procesando foto ${file.name}:`, err);
          pendingInBatch++;
          newPending.push({
            id: `pend-${Date.now()}-${i}`,
            fileName: file.name,
            previewUrl: '',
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
          description: 'Revisa los pendientes debajo de la zona de fotos para completarlos.',
        });
      } else if (pendingInBatch > 0) {
        toast({
          title: `${pendingInBatch} foto${pendingInBatch > 1 ? 's' : ''} requiere${pendingInBatch > 1 ? 'n' : ''} revisión`,
          description: 'Usa las sugerencias o carga los datos al formulario en un clic.',
        });
      }
    },
    [
      clientes,
      defaultFechaCarga,
      existingConduceNumbers,
      lockedLab,
      onAutoAddConduce,
      selectedLab,
      setPendingItems,
    ]
  );

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      processFiles(e.target.files);
      e.target.value = '';
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    if (isProcessing || loadingClientes) return;
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      processFiles(e.dataTransfer.files);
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
              Subida Automática por Fotos
            </CardTitle>
            {lastEngine && (
              <Badge
                variant="outline"
                className={
                  lastEngine === 'gemini'
                    ? 'text-[10px] border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                    : 'text-[10px] border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                }
              >
                {lastEngine === 'gemini' ? (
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
            Sube una o varias fotos de conduces y se agregarán automáticamente al listado.
          </CardDescription>
        </CardHeader>

        <CardContent className="pt-4 space-y-3">
          {/* Hidden Inputs */}
          <input
            ref={fileInputRef}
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

          {/* Dropzone */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              if (!isProcessing && !loadingClientes) setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={handleDrop}
            onClick={() => {
              if (!isProcessing && !loadingClientes) fileInputRef.current?.click();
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
                    Procesando foto {progressIndex} de {progressTotal}...
                  </span>
                </div>
                <Progress value={progressPct} className="h-2" />
                {currentFileName && (
                  <p className="text-[11px] text-muted-foreground truncate px-2">
                    {currentFileName}
                  </p>
                )}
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
          <div className="grid grid-cols-2 gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isProcessing || loadingClientes}
              onClick={() => fileInputRef.current?.click()}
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

          {/* Session counters */}
          {(autoAddedCount > 0 || pendingItems.length > 0) && (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              {autoAddedCount > 0 && (
                <Badge className="bg-green-600/15 text-green-700 dark:text-green-300 border border-green-600/30 text-[11px] font-semibold">
                  <CheckCircle2 className="h-3 w-3 mr-1" />
                  {autoAddedCount} agregado{autoAddedCount > 1 ? 's' : ''} por foto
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
          {geminiMissingKey && (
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
                      ) : null}

                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center justify-between gap-1">
                          <Badge
                            variant="outline"
                            className="text-[10px] border-amber-500/50 bg-amber-500/10 text-amber-800 dark:text-amber-300 font-semibold"
                          >
                            {item.reasonLabel}
                          </Badge>
                          <button
                            type="button"
                            onClick={() => handleDismissPending(item.id)}
                            className="text-muted-foreground hover:text-destructive p-0.5 cursor-pointer bg-transparent border-none"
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
                              Ciudad:{' '}
                              <strong className="text-foreground">{item.extracted.ciudad}</strong>
                            </span>
                          )}
                          {item.extracted.fecha && (
                            <span>
                              Fecha:{' '}
                              <strong className="text-foreground">{item.extracted.fecha}</strong>
                            </span>
                          )}
                        </div>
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
