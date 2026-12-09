import { useState, useMemo, useEffect } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { AlertTriangle, Plus, X, Loader2 } from 'lucide-react';
import { Conduce } from '@/types/conduces';

interface IncompleteRelacionDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  relacionNombre: string;
  expectedTotal: number;
  scannedConduces: string[];
  availableConduces: Conduce[];
  onConfirm: (missingConduces: string[], nota: string) => Promise<void>;
}

const IncompleteRelacionDialog = ({
  open,
  onOpenChange,
  relacionNombre,
  expectedTotal,
  scannedConduces,
  availableConduces,
  onConfirm,
}: IncompleteRelacionDialogProps) => {
  const [inputValue, setInputValue] = useState('');
  const [missingList, setMissingList] = useState<string[]>([]);
  const [nota, setNota] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  const missingCount = Math.max(0, expectedTotal - scannedConduces.length);

  // Reset dialog state whenever it opens
  useEffect(() => {
    if (open) {
      setInputValue('');
      setMissingList([]);
      setNota('');
      setIsSaving(false);
    }
  }, [open]);

  const scannedSet = useMemo(() => new Set(scannedConduces), [scannedConduces]);

  // Suggestions of unscanned conduces matching typed prefix
  const suggestions = useMemo(() => {
    const query = inputValue.trim().toLowerCase();
    if (!query) return [];
    const addedSet = new Set(missingList);
    return availableConduces
      .filter((c) => {
        if (!c.numeroConduce) return false;
        if (scannedSet.has(c.numeroConduce) || addedSet.has(c.numeroConduce)) return false;
        return (
          c.numeroConduce.toLowerCase().includes(query) ||
          (c.razonSocial && c.razonSocial.toLowerCase().includes(query))
        );
      })
      .slice(0, 6);
  }, [inputValue, availableConduces, scannedSet, missingList]);

  const handleAddConduce = (value?: string) => {
    const num = (value ?? inputValue).trim();
    if (!num) return;
    if (!missingList.includes(num)) {
      setMissingList((prev) => [...prev, num]);
    }
    setInputValue('');
  };

  const handleRemoveConduce = (num: string) => {
    setMissingList((prev) => prev.filter((item) => item !== num));
  };

  const handleSubmit = async () => {
    if (isSaving) return;
    const pendingInput = inputValue.trim();
    const finalMissing = pendingInput && !missingList.includes(pendingInput)
      ? [...missingList, pendingInput]
      : missingList;

    setIsSaving(true);
    try {
      await onConfirm(finalMissing, nota.trim());
      onOpenChange(false);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(nextOpen) => !isSaving && onOpenChange(nextOpen)}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-amber-700 dark:text-amber-400">
            <AlertTriangle className="h-5 w-5" />
            Marcar Relación {relacionNombre} como Incompleta
          </DialogTitle>
          <DialogDescription>
            Indica el número del conduce (o conduces) que faltó para mostrarlo en Control de Conduces.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          {/* Summary */}
          <div className="grid grid-cols-3 gap-2 rounded-lg border bg-muted/30 p-3 text-center">
            <div>
              <p className="text-[11px] text-muted-foreground">Esperados</p>
              <p className="text-base font-bold">{expectedTotal}</p>
            </div>
            <div>
              <p className="text-[11px] text-muted-foreground">Escaneados</p>
              <p className="text-base font-bold text-green-600">{scannedConduces.length}</p>
            </div>
            <div>
              <p className="text-[11px] text-muted-foreground">Faltantes</p>
              <p className="text-base font-bold text-amber-600">{missingCount}</p>
            </div>
          </div>

          {/* Missing conduce number input */}
          <div className="space-y-2">
            <Label htmlFor="missing-conduce-input" className="text-sm font-medium">
              ¿Cuál conduce faltó?
            </Label>
            <div className="flex gap-2">
              <Input
                id="missing-conduce-input"
                type="text"
                placeholder="Escribe el número de conduce faltante..."
                value={inputValue}
                onChange={(e) => setInputValue(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddConduce();
                  }
                }}
                disabled={isSaving}
                autoFocus
                className="font-mono"
              />
              <Button
                type="button"
                variant="outline"
                onClick={() => handleAddConduce()}
                disabled={isSaving || !inputValue.trim()}
                className="shrink-0 gap-1"
              >
                <Plus className="h-4 w-4" />
                Agregar
              </Button>
            </div>

            {/* Matching unscanned conduces suggestions */}
            {suggestions.length > 0 && (
              <div className="rounded-md border bg-background divide-y max-h-36 overflow-y-auto">
                {suggestions.map((c) => (
                  <button
                    key={c.id || c.numeroConduce}
                    type="button"
                    onClick={() => handleAddConduce(c.numeroConduce)}
                    className="w-full px-3 py-1.5 text-left text-xs hover:bg-muted/60 flex items-center justify-between gap-2"
                  >
                    <span className="font-mono font-semibold text-foreground">{c.numeroConduce}</span>
                    <span className="text-muted-foreground truncate">
                      {c.razonSocial || c.encomendado || ''}
                    </span>
                  </button>
                ))}
              </div>
            )}

            {/* Added missing conduces chips */}
            {missingList.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {missingList.map((num) => (
                  <Badge
                    key={num}
                    variant="destructive"
                    className="gap-1 font-mono text-xs py-1 px-2"
                  >
                    {num}
                    <button
                      type="button"
                      onClick={() => handleRemoveConduce(num)}
                      className="hover:opacity-75"
                      title="Quitar"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </Badge>
                ))}
              </div>
            )}

            {missingList.length === 0 && !inputValue.trim() && (
              <p className="text-xs text-muted-foreground">
                Escribe el número del conduce que faltó y pulsa <strong>Agregar</strong> (o confirma directamente si no tienes el número).
              </p>
            )}
          </div>

          {/* Optional note */}
          <div className="space-y-1.5">
            <Label htmlFor="missing-nota-input" className="text-xs text-muted-foreground">
              Nota adicional (opcional)
            </Label>
            <Input
              id="missing-nota-input"
              type="text"
              placeholder="Ej: Conduce no vino en el lote..."
              value={nota}
              onChange={(e) => setNota(e.target.value)}
              disabled={isSaving}
            />
          </div>
        </div>

        <DialogFooter className="gap-2 sm:gap-0">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={isSaving}
          >
            Cancelar
          </Button>
          <Button
            type="button"
            variant="default"
            onClick={handleSubmit}
            disabled={isSaving}
            className="bg-amber-600 hover:bg-amber-700 text-white gap-1.5"
          >
            {isSaving ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Guardando...
              </>
            ) : (
              <>
                <AlertTriangle className="h-4 w-4" />
                Marcar como incompleta
              </>
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default IncompleteRelacionDialog;
