import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { CheckCircle2, Lock, RotateCcw, Hash, PackageCheck, AlertTriangle, FlaskConical } from 'lucide-react';

export const LABORATORIOS_RELACION = [
  'LAM',
  'Fersuaz',
  'Taapharmaceutica',
  'Innovacion Quimica',
  'Krishpar Care Dominicana',
] as const;

export interface LastRelacionNotice {
  tipo: 'completa' | 'incompleta';
  relacion: string;
  laboratorio?: string;
  escaneados: number;
  cantidad: number;
  faltantes?: string[];
}

interface RelacionSelectorProps {
  selectedLaboratorio: string;
  onLaboratorioChange: (laboratorio: string) => void;
  selectedRelacion: string;
  onRelacionChange: (relacion: string) => void;
  relacionCantidad: string;
  onRelacionCantidadChange: (cantidad: string) => void;
  scannedCountForRelacion: number;
  onResetRelacion?: () => void;
  onOpenMarkIncomplete?: () => void;
  lastNotice?: LastRelacionNotice | null;
  onReadyToScan?: () => void;
  disabled?: boolean;
}

const RelacionSelector = ({
  selectedLaboratorio,
  onLaboratorioChange,
  selectedRelacion,
  onRelacionChange,
  relacionCantidad,
  onRelacionCantidadChange,
  scannedCountForRelacion,
  onResetRelacion,
  onOpenMarkIncomplete,
  lastNotice,
  onReadyToScan,
  disabled = false,
}: RelacionSelectorProps) => {
  const trimmedLab = selectedLaboratorio.trim();
  const trimmedRelacion = selectedRelacion.trim();
  const parsedCantidad = parseInt(relacionCantidad, 10);
  const hasValidCantidad = !isNaN(parsedCantidad) && parsedCantidad > 0;
  const isConfigured = Boolean(trimmedLab && trimmedRelacion && hasValidCantidad);
  const isCompleted = isConfigured && scannedCountForRelacion >= parsedCantidad;
  const remaining = isConfigured ? Math.max(0, parsedCantidad - scannedCountForRelacion) : 0;
  const progressPercent = isConfigured
    ? Math.min(100, Math.round((scannedCountForRelacion / parsedCantidad) * 100))
    : 0;

  const handleCantidadChange = (raw: string) => {
    if (raw === '') {
      onRelacionCantidadChange('');
      return;
    }
    const digitsOnly = raw.replace(/\D/g, '');
    onRelacionCantidadChange(digitsOnly);
  };

  const handleCantidadKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && isConfigured && !isCompleted && onReadyToScan) {
      e.preventDefault();
      onReadyToScan();
    }
  };

  return (
    <div className="space-y-3 rounded-xl border border-border/70 bg-muted/20 p-3.5">
      {!isConfigured && lastNotice && (
        <div
          className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-xs ${
            lastNotice.tipo === 'completa'
              ? 'border-green-500/40 bg-green-50/80 text-green-800 dark:bg-green-950/30 dark:text-green-200'
              : 'border-amber-500/40 bg-amber-50/80 text-amber-800 dark:bg-amber-950/30 dark:text-amber-200'
          }`}
        >
          {lastNotice.tipo === 'completa' ? (
            <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-green-600" />
          ) : (
            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-amber-600" />
          )}
          <div>
            {lastNotice.tipo === 'completa' ? (
              <span>
                <strong>
                  Relación {lastNotice.relacion}
                  {lastNotice.laboratorio ? ` (${lastNotice.laboratorio})` : ''} completada
                </strong>{' '}
                ({lastNotice.escaneados}/{lastNotice.cantidad}). Ingresa un nuevo número de relación y cantidad para continuar.
              </span>
            ) : (
              <span>
                <strong>
                  Relación {lastNotice.relacion}
                  {lastNotice.laboratorio ? ` (${lastNotice.laboratorio})` : ''} marcada como incompleta
                </strong>{' '}
                ({lastNotice.escaneados}/{lastNotice.cantidad}
                {lastNotice.faltantes && lastNotice.faltantes.length > 0
                  ? ` · Faltante: ${lastNotice.faltantes.join(', ')}`
                  : ''}
                ). Ingresa una nueva relación y cantidad para continuar.
              </span>
            )}
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="space-y-1.5">
          <Label htmlFor="relacion-laboratorio" className="text-sm font-medium flex items-center gap-1.5">
            <FlaskConical className="h-3.5 w-3.5 text-royal-blue" />
            Laboratorio
          </Label>
          <Select
            value={selectedLaboratorio}
            onValueChange={onLaboratorioChange}
            disabled={disabled}
          >
            <SelectTrigger id="relacion-laboratorio" className="h-10 bg-background rounded-lg">
              <SelectValue placeholder="Seleccionar laboratorio" />
            </SelectTrigger>
            <SelectContent>
              {LABORATORIOS_RELACION.map((lab) => (
                <SelectItem key={lab} value={lab}>
                  {lab}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="relacion-numero" className="text-sm font-medium flex items-center gap-1.5">
            <Hash className="h-3.5 w-3.5 text-royal-blue" />
            Número de Relación
          </Label>
          <Input
            id="relacion-numero"
            type="text"
            inputMode="text"
            placeholder="Ej: 2324"
            value={selectedRelacion}
            onChange={(e) => onRelacionChange(e.target.value)}
            disabled={disabled}
            autoComplete="off"
            className="h-10 bg-background rounded-lg"
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="relacion-cantidad" className="text-sm font-medium flex items-center gap-1.5">
            <PackageCheck className="h-3.5 w-3.5 text-royal-blue" />
            Cantidad de Conduces
          </Label>
          <Input
            id="relacion-cantidad"
            type="number"
            inputMode="numeric"
            min={1}
            step={1}
            placeholder="Ej: 20"
            value={relacionCantidad}
            onChange={(e) => handleCantidadChange(e.target.value)}
            onKeyDown={handleCantidadKeyDown}
            disabled={disabled}
            autoComplete="off"
            className="h-10 bg-background rounded-lg"
          />
        </div>
      </div>

      {!isConfigured ? (
        <div className="flex items-center gap-2 rounded-lg border border-amber-300/70 bg-amber-50/80 dark:bg-amber-950/30 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">
          <Lock className="h-4 w-4 shrink-0" />
          <span>
            Selecciona el <strong>laboratorio</strong> e ingresa el <strong>número de relación</strong> y la <strong>cantidad de conduces</strong> para habilitar el escaneo.
          </span>
        </div>
      ) : isCompleted ? (
        <div className="space-y-2 rounded-lg border border-green-500/50 bg-green-50/80 dark:bg-green-950/30 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-semibold text-green-700 dark:text-green-300">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>
                Relación {trimmedRelacion} ({trimmedLab}) completada ({scannedCountForRelacion} / {parsedCantidad})
              </span>
            </div>
            {onResetRelacion && (
              <Button
                type="button"
                size="sm"
                variant="default"
                onClick={onResetRelacion}
                className="h-7 px-3 text-xs bg-green-600 hover:bg-green-700 text-white gap-1.5"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Nueva relación
              </Button>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-2.5 rounded-lg border border-blue-200/80 bg-blue-50/60 dark:bg-blue-950/20 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="outline" className="border-royal-blue/40 bg-background text-royal-blue font-semibold">
                {trimmedLab}
              </Badge>
              <Badge variant="default" className="bg-royal-blue text-white">
                Relación {trimmedRelacion}
              </Badge>
              <span className="text-xs font-semibold text-foreground">
                {scannedCountForRelacion} / {parsedCantidad} escaneados
              </span>
              <span className="text-xs text-muted-foreground">
                ({remaining} {remaining === 1 ? 'restante' : 'restantes'})
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              {onOpenMarkIncomplete && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={onOpenMarkIncomplete}
                  className="h-7 px-2.5 text-xs border-amber-500/70 text-amber-700 hover:bg-amber-50 hover:text-amber-800 dark:text-amber-300 dark:hover:bg-amber-950/40 gap-1"
                >
                  <AlertTriangle className="h-3.5 w-3.5" />
                  Marcar incompleta ({remaining === 1 ? 'falta 1' : `faltan ${remaining}`})
                </Button>
              )}
              {onResetRelacion && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={onResetRelacion}
                  className="h-7 px-2 text-xs text-muted-foreground hover:text-foreground gap-1"
                >
                  <RotateCcw className="h-3 w-3" />
                  Cambiar
                </Button>
              )}
            </div>
          </div>
          <div className="w-full bg-muted rounded-full h-2 overflow-hidden">
            <div
              className="bg-royal-blue h-2 rounded-full transition-all duration-300"
              style={{ width: `${progressPercent}%` }}
            />
          </div>
        </div>
      )}
    </div>
  );
};

export default RelacionSelector;
