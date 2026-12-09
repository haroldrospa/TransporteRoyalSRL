import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { AlertCircle, AlertTriangle, Plus, Clock, Package, CheckCircle2, Trash2, Loader2 } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { toast } from '@/hooks/use-toast';
import { useState, useEffect } from 'react';
import { resolveMissingConduceInRelacion } from '@/services/conduces/relationOperations';

function getCandidateFechaFormats(fechaYMD: string): string[] {
  const clean = fechaYMD.split('T')[0];
  const parts = clean.split('-');
  if (parts.length !== 3) return [fechaYMD];
  const [year, monthPadded, dayPadded] = parts;
  const dayNum = String(Number(dayPadded));
  const monthNum = String(Number(monthPadded));
  return Array.from(
    new Set([
      clean,
      `${dayPadded}/${monthPadded}/${year}`,
      `${dayNum}/${monthNum}/${year}`,
      `${dayNum}/${monthPadded}/${year}`,
      `${dayPadded}/${monthNum}/${year}`,
    ])
  );
}

interface PendingConducesDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  relacion: {
    id: string;
    nombre: string;
    descripcion?: string;
  };
  fecha: string;
  region?: string;
  conducesPendientes: string[];
  conducesNoRecibidos: string[];
  conducesSinRelacion?: string[];
  conducesRecibidos?: string[];
  esIncompleta?: boolean;
  conducesFaltantesCarga?: string[];
  cantidadEsperada?: number;
  notaIncompleta?: string;
  onUpdate: () => void;
}

const PendingConducesDialog = ({
  open,
  onOpenChange,
  relacion,
  fecha,
  region = 'Norte',
  conducesPendientes,
  conducesNoRecibidos,
  conducesSinRelacion = [],
  conducesRecibidos = [],
  esIncompleta = false,
  conducesFaltantesCarga = [],
  cantidadEsperada,
  notaIncompleta,
  onUpdate
}: PendingConducesDialogProps) => {
  const [marking, setMarking] = useState<string | null>(null);
  const [resolvingMissing, setResolvingMissing] = useState<string | null>(null);
  const [conduceInput, setConduceInput] = useState('');
  const [isAdding, setIsAdding] = useState(false);
  const [isDeletingAll, setIsDeletingAll] = useState(false);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [lazySinRelacion, setLazySinRelacion] = useState<string[]>(conducesSinRelacion);
  const [loadingSinRelacion, setLoadingSinRelacion] = useState(false);

  const handleResolveFaltanteCarga = async (conduceNumber: string) => {
    setResolvingMissing(conduceNumber);
    try {
      await resolveMissingConduceInRelacion(conduceNumber, relacion.id);
      toast({
        title: 'Conduce resuelto',
        description: `Se quitó la marca de faltante del conduce ${conduceNumber}`,
      });
      onUpdate();
    } catch (error) {
      console.error('Error resolviendo conduce faltante:', error);
      toast({
        title: 'Error',
        description: 'No se pudo actualizar el estado del conduce faltante',
        variant: 'destructive',
      });
    } finally {
      setResolvingMissing(null);
    }
  };

  // Cargar conduces sin relación bajo demanda solo para la fecha y región seleccionadas
  useEffect(() => {
    if (!open || !fecha) return;
    if (conducesSinRelacion.length > 0) {
      setLazySinRelacion(conducesSinRelacion);
      return;
    }

    let cancelled = false;
    setLoadingSinRelacion(true);

    (async () => {
      try {
        const candidateDates = getCandidateFechaFormats(fecha);
        const { data, error } = await supabase
          .from('conduces')
          .select('numero_conduce, region')
          .or('relacion.is.null,relacion.eq.')
          .in('fecha_carga', candidateDates);

        if (error) throw error;
        if (!cancelled) {
          const matching = (data || [])
            .filter((c: any) => (c.region || 'Norte') === region)
            .map((c: any) => c.numero_conduce);
          setLazySinRelacion(matching);
        }
      } catch (err) {
        console.error('Error cargando conduces sin relación:', err);
      } finally {
        if (!cancelled) setLoadingSinRelacion(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [open, fecha, region, conducesSinRelacion]);

  const handleAddNoRecibido = async () => {
    if (!conduceInput.trim()) {
      toast({
        title: "Error",
        description: "Ingrese un número de conduce",
        variant: "destructive"
      });
      return;
    }

    setIsAdding(true);
    try {
      // Verificar si ya está marcado como no recibido
      const { data: existing } = await supabase
        .from('verified_shipments')
        .select('id')
        .eq('conduce_number', conduceInput.trim())
        .eq('scan_type', 'conduce_no_recibido')
        .maybeSingle();

      if (existing) {
        toast({
          title: "Advertencia",
          description: "Este conduce ya está marcado como no recibido",
          variant: "destructive"
        });
        return;
      }

      // Marcar como no recibido
      const { error } = await supabase
        .from('verified_shipments')
        .insert({
          conduce_number: conduceInput.trim(),
          scan_type: 'conduce_no_recibido',
          encomendado: relacion.nombre,
          user_name: 'Manual'
        });

      if (error) throw error;

      toast({
        title: "Éxito",
        description: "Conduce marcado como no recibido"
      });
      
      setConduceInput('');
      onUpdate();
    } catch (error) {
      console.error('Error marking conduce:', error);
      toast({
        title: "Error",
        description: "Error al marcar conduce",
        variant: "destructive"
      });
    } finally {
      setIsAdding(false);
    }
  };

  const handleRemoveNoRecibido = async (conduceNumber: string) => {
    setMarking(conduceNumber);
    try {
      const { error } = await supabase
        .from('verified_shipments')
        .delete()
        .eq('conduce_number', conduceNumber)
        .eq('scan_type', 'conduce_no_recibido');

      if (error) throw error;

      toast({
        title: "Éxito",
        description: "Conduce removido de no recibidos"
      });
      onUpdate();
    } catch (error) {
      console.error('Error removing conduce:', error);
      toast({
        title: "Error",
        description: "Error al remover conduce",
        variant: "destructive"
      });
    } finally {
      setMarking(null);
    }
  };

  const handleDeleteRecibido = async (conduceNumber: string) => {
    setDeleting(conduceNumber);
    try {
      const { error } = await supabase
        .from('verified_shipments')
        .delete()
        .eq('conduce_number', conduceNumber)
        .eq('scan_type', 'conduce_nave');

      if (error) throw error;

      toast({
        title: "Éxito",
        description: `Conduce ${conduceNumber} eliminado de recibidos`
      });
      onUpdate();
    } catch (error) {
      console.error('Error deleting conduce:', error);
      toast({
        title: "Error",
        description: "Error al eliminar conduce",
        variant: "destructive"
      });
    } finally {
      setDeleting(null);
    }
  };

  const handleDeleteAllRecibidos = async () => {
    if (conducesRecibidos.length === 0) return;
    
    setIsDeletingAll(true);
    try {
      const { error } = await supabase
        .from('verified_shipments')
        .delete()
        .in('conduce_number', conducesRecibidos)
        .eq('scan_type', 'conduce_nave');

      if (error) throw error;

      toast({
        title: "Éxito",
        description: `${conducesRecibidos.length} conduces eliminados de recibidos`
      });
      onUpdate();
    } catch (error) {
      console.error('Error deleting all conduces:', error);
      toast({
        title: "Error",
        description: "Error al eliminar conduces",
        variant: "destructive"
      });
    } finally {
      setIsDeletingAll(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[80vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="text-xl">
            Conduces Faltantes - Relación {relacion.nombre}
          </DialogTitle>
          {relacion.descripcion && (
            <p className="text-sm text-muted-foreground">
              {relacion.descripcion}
            </p>
          )}
        </DialogHeader>

        <div className="space-y-6">
          {/* Relación marcada como incompleta al cargar */}
          {(esIncompleta || conducesFaltantesCarga.length > 0) && (
            <div className="rounded-xl border border-amber-400/80 bg-amber-50/80 dark:bg-amber-950/30 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-semibold text-base flex items-center gap-2 text-amber-800 dark:text-amber-200">
                  <AlertTriangle className="h-5 w-5 text-amber-600" />
                  Relación Incompleta — Conduce(s) Faltante(s)
                </h3>
                {cantidadEsperada && (
                  <Badge variant="outline" className="border-amber-500 text-amber-800 dark:text-amber-200">
                    Esperados: {cantidadEsperada}
                  </Badge>
                )}
              </div>

              {conducesFaltantesCarga.length > 0 ? (
                <div className="grid gap-2">
                  {conducesFaltantesCarga.map((conduce) => (
                    <div
                      key={conduce}
                      className="flex items-center justify-between p-3 border border-destructive/40 bg-background rounded-lg"
                    >
                      <div className="flex items-center gap-2">
                        <Badge variant="destructive" className="text-[11px]">
                          Faltó
                        </Badge>
                        <span className="font-mono font-semibold text-destructive">{conduce}</span>
                      </div>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => handleResolveFaltanteCarga(conduce)}
                        disabled={resolvingMissing === conduce}
                        className="text-xs"
                      >
                        {resolvingMissing === conduce ? 'Actualizando...' : 'Marcar resuelto'}
                      </Button>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-amber-800/90 dark:text-amber-300">
                  Esta relación fue marcada con conduce incompleto al cargar (sin número de conduce especificado).
                </p>
              )}

              {notaIncompleta && (
                <p className="text-xs text-muted-foreground border-t border-amber-300/60 pt-2">
                  <strong>Nota:</strong> {notaIncompleta}
                </p>
              )}
            </div>
          )}

          {/* Conduces Recibidos (Escaneados) */}
          <div>
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2">
                <h3 className="font-semibold text-lg flex items-center gap-2">
                  <CheckCircle2 className="h-5 w-5 text-green-500" />
                  Conduces Recibidos (Escaneados)
                </h3>
                <Badge variant="secondary" className="bg-green-100 text-green-700">{conducesRecibidos.length}</Badge>
              </div>
              {conducesRecibidos.length > 0 && (
                <Button
                  size="sm"
                  variant="destructive"
                  onClick={handleDeleteAllRecibidos}
                  disabled={isDeletingAll}
                >
                  <Trash2 className="h-4 w-4 mr-1" />
                  {isDeletingAll ? 'Eliminando...' : 'Eliminar Todos'}
                </Button>
              )}
            </div>
            {conducesRecibidos.length === 0 ? (
              <p className="text-sm text-muted-foreground">No hay conduces escaneados aún</p>
            ) : (
              <div className="grid gap-2 max-h-60 overflow-y-auto">
                {conducesRecibidos.map((conduce) => (
                  <div
                    key={conduce}
                    className="flex items-center justify-between p-3 border border-green-500/30 bg-green-50 rounded-lg"
                  >
                    <span className="font-mono font-medium text-green-700">{conduce}</span>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => handleDeleteRecibido(conduce)}
                      disabled={deleting === conduce || isDeletingAll}
                      className="text-destructive hover:text-destructive hover:bg-destructive/10"
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Conduces Pendientes */}
          <div>
            <div className="flex items-center gap-2 mb-3">
              <h3 className="font-semibold text-lg flex items-center gap-2">
                <Clock className="h-5 w-5 text-orange-500" />
                Conduces Pendientes por Escanear
              </h3>
              <Badge variant="secondary">{conducesPendientes.length}</Badge>
            </div>
            {conducesPendientes.length === 0 ? (
              <p className="text-sm text-muted-foreground">Todos los conduces han sido escaneados</p>
            ) : (
              <div className="grid gap-2 max-h-60 overflow-y-auto">
                {conducesPendientes.map((conduce) => (
                  <div
                    key={conduce}
                    className="flex items-center justify-between p-3 border border-orange-500/30 bg-orange-50 rounded-lg"
                  >
                    <span className="font-mono font-medium text-orange-700">{conduce}</span>
                    <Badge variant="outline" className="text-orange-600 border-orange-600">
                      Pendiente
                    </Badge>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Conduces Sin Relación */}
          {(loadingSinRelacion || lazySinRelacion.length > 0) && (
            <div>
              <div className="flex items-center gap-2 mb-3">
                <h3 className="font-semibold text-lg flex items-center gap-2">
                  <Package className="h-5 w-5 text-blue-500" />
                  Conduces Sin Relación Asignada
                </h3>
                {loadingSinRelacion ? (
                  <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
                ) : (
                  <Badge variant="secondary">{lazySinRelacion.length}</Badge>
                )}
              </div>
              {!loadingSinRelacion && (
                <>
                  <div className="grid gap-2 max-h-60 overflow-y-auto">
                    {lazySinRelacion.map((conduce) => (
                      <div
                        key={conduce}
                        className="flex items-center justify-between p-3 border border-blue-500/30 bg-blue-50 rounded-lg"
                      >
                        <span className="font-mono font-medium text-blue-700">{conduce}</span>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setConduceInput(conduce);
                          }}
                          className="text-blue-600 border-blue-600 hover:bg-blue-50"
                        >
                          Usar
                        </Button>
                      </div>
                    ))}
                  </div>
                  <p className="text-xs text-muted-foreground mt-2">
                    Estos conduces de esta fecha no tienen relación asignada
                  </p>
                </>
              )}
            </div>
          )}

          {/* Agregar Conduce No Recibido */}
          <div>
            <h3 className="font-semibold text-lg mb-3">Agregar Conduce No Recibido</h3>
            <div className="flex gap-2">
              <Input
                placeholder="Número de conduce"
                value={conduceInput}
                onChange={(e) => setConduceInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    handleAddNoRecibido();
                  }
                }}
                className="font-mono"
              />
              <Button
                onClick={handleAddNoRecibido}
                disabled={isAdding || !conduceInput.trim()}
              >
                <Plus className="h-4 w-4 mr-1" />
                Agregar
              </Button>
            </div>
            <p className="text-xs text-muted-foreground mt-2">
              Ingrese cualquier número de conduce que no fue recibido por el laboratorio
            </p>
          </div>

          {/* Conduces No Recibidos */}
          <div>
            <div className="flex items-center gap-2 mb-3">
              <h3 className="font-semibold text-lg flex items-center gap-2">
                <AlertCircle className="h-5 w-5 text-destructive" />
                Conduces No Recibidos
              </h3>
              <Badge variant="destructive">{conducesNoRecibidos.length}</Badge>
            </div>
            {conducesNoRecibidos.length === 0 ? (
              <p className="text-sm text-muted-foreground">No hay conduces marcados como no recibidos</p>
            ) : (
              <div className="grid gap-2">
                {conducesNoRecibidos.map((conduce) => (
                  <div
                    key={conduce}
                    className="flex items-center justify-between p-3 border border-destructive/30 bg-destructive/5 rounded-lg"
                  >
                    <span className="font-mono font-medium text-destructive">{conduce}</span>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => handleRemoveNoRecibido(conduce)}
                      disabled={marking === conduce}
                    >
                      Remover
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
};

export default PendingConducesDialog;
