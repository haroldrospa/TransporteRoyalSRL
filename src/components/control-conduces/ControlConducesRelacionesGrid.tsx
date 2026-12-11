import { useState, useMemo, useEffect } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { CheckCircle2, Clock, Package, TrendingUp, AlertCircle, AlertTriangle, Send, Loader2, FlaskConical } from 'lucide-react';
import { Skeleton } from '@/components/ui/skeleton';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import PendingConducesDialog from './PendingConducesDialog';
import type { RelacionConducesData } from '@/hooks/useControlConduces';
import { sortFechasSmart } from '@/utils/controlConducesDateSort';

const INITIAL_VISIBLE_DATES = 15;
const DATES_STEP = 15;

interface ControlConducesRelacionesGridProps {
  relacionesPorFecha: Record<string, RelacionConducesData[]>;
  loading: boolean;
  onUpdate: () => void;
  hasDateFilter?: boolean;
  onClearDateFilter?: () => void;
  hideDateHeading?: boolean;
}

const ControlConducesRelacionesGrid = ({
  relacionesPorFecha,
  loading,
  onUpdate,
  hasDateFilter = false,
  onClearDateFilter,
  hideDateHeading = false
}: ControlConducesRelacionesGridProps) => {
  const [selectedRelacion, setSelectedRelacion] = useState<RelacionConducesData | null>(null);
  const [sendingToLab, setSendingToLab] = useState<string | null>(null);
  const [visibleDatesCount, setVisibleDatesCount] = useState(INITIAL_VISIBLE_DATES);

  useEffect(() => {
    setVisibleDatesCount(INITIAL_VISIBLE_DATES);
  }, [hasDateFilter]);

  const fechasOrdenadas = useMemo(
    () => sortFechasSmart(Object.keys(relacionesPorFecha || {})),
    [relacionesPorFecha]
  );

  const visibleFechas = useMemo(
    () => (hasDateFilter ? fechasOrdenadas : fechasOrdenadas.slice(0, visibleDatesCount)),
    [fechasOrdenadas, hasDateFilter, visibleDatesCount]
  );

  const selectedPendientes = useMemo(() => {
    if (!selectedRelacion) return [];
    const recibidosSet = new Set(selectedRelacion.conducesRecibidosLista || []);
    const noRecibidosSet = new Set(selectedRelacion.conducesNoRecibidosLista || []);
    return (selectedRelacion.listaConduces || []).filter(
      (c) => !recibidosSet.has(c) && !noRecibidosSet.has(c)
    );
  }, [selectedRelacion]);

  const handleSendToLab = async (e: React.MouseEvent, relacion: RelacionConducesData) => {
    e.stopPropagation();
    
    if (sendingToLab) return;
    
    setSendingToLab(relacion.id);
    
    try {
      const updatePayload = {
        enviado_laboratorio: true,
        fecha_envio_laboratorio: new Date().toISOString(),
      };
      const query = relacion.relacionFechaId
        ? supabase.from('relacion_conduces_fechas').update(updatePayload).eq('id', relacion.relacionFechaId)
        : supabase
            .from('relacion_conduces_fechas')
            .update(updatePayload)
            .eq('relacion_id', relacion.relacion.id)
            .eq('fecha_carga', relacion.fecha);

      const { error } = await query;

      if (error) throw error;

      toast.success(`Relación ${relacion.relacion.nombre} marcada como enviada a laboratorio`);
      onUpdate();
    } catch (error) {
      console.error('Error sending to lab:', error);
      toast.error('Error al marcar como enviada a laboratorio');
    } finally {
      setSendingToLab(null);
    }
  };

  if (loading) {
    return (
      <div className="px-4 space-y-6">
        {[1, 2].map(i => (
          <div key={i} className="space-y-3">
            <Skeleton className="h-8 w-48" />
            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
              {[1, 2, 3, 4].map(j => (
                <Skeleton key={j} className="h-40" />
              ))}
            </div>
          </div>
        ))}
      </div>
    );
  }

  if (fechasOrdenadas.length === 0) {
    return (
      <div className="px-4">
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-12 gap-3">
            <Package className="h-12 w-12 text-muted-foreground" />
            <p className="text-lg font-medium text-muted-foreground text-center">
              {hasDateFilter
                ? 'No hay relaciones para las fechas seleccionadas'
                : 'No hay relaciones registradas'}
            </p>
            {hasDateFilter && onClearDateFilter && (
              <Button variant="outline" size="sm" onClick={onClearDateFilter}>
                Limpiar filtro de fecha
              </Button>
            )}
          </CardContent>
        </Card>
      </div>
    );
  }

  const remainingDatesCount = fechasOrdenadas.length - visibleFechas.length;

  return (
    <div className="px-4 space-y-8">
      {visibleFechas.map(fecha => {
        const parsedHeadingDate = fecha ? new Date(fecha + 'T00:00:00') : null;
        const formattedFecha =
          parsedHeadingDate && !isNaN(parsedHeadingDate.getTime())
            ? parsedHeadingDate.toLocaleDateString('es-DO', {
                weekday: 'long',
                year: 'numeric',
                month: 'long',
                day: 'numeric'
              })
            : fecha || 'Sin fecha';
        const relacionesDelDia = Array.isArray(relacionesPorFecha[fecha])
          ? relacionesPorFecha[fecha]
          : [];

        // Agrupar relaciones del día por laboratorio
        const gruposPorLabMap = new Map<string, RelacionConducesData[]>();
        relacionesDelDia.forEach((rel) => {
          const labName = rel.laboratorio || 'Sin laboratorio';
          const list = gruposPorLabMap.get(labName) || [];
          list.push(rel);
          gruposPorLabMap.set(labName, list);
        });
        const LAB_PRIORITY = [
          'LAM',
          'Fersuaz',
          'Taapharmaceutica',
          'Innovacion Quimica',
          'Krishpar Care Dominicana',
        ];
        const gruposPorLab = Array.from(gruposPorLabMap.entries()).sort(([labA], [labB]) => {
          const idxA = LAB_PRIORITY.indexOf(labA);
          const idxB = LAB_PRIORITY.indexOf(labB);
          if (idxA !== -1 && idxB !== -1) return idxA - idxB;
          if (idxA !== -1) return -1;
          if (idxB !== -1) return 1;
          if (labA === 'Sin laboratorio') return 1;
          if (labB === 'Sin laboratorio') return -1;
          return labA.localeCompare(labB);
        });

        return (
        <div key={fecha || 'sin-fecha'} className="space-y-6">
          {!hideDateHeading && (
            <div className="flex items-center gap-3">
              <h2 className="text-xl font-bold text-primary capitalize">
                {formattedFecha}
              </h2>
              <Badge variant="outline" className="ml-auto">
                {relacionesDelDia.length} {relacionesDelDia.length === 1 ? 'relación' : 'relaciones'}
              </Badge>
            </div>
          )}

          {gruposPorLab.map(([labName, relacionesDelLab]) => {
            const labTotal = relacionesDelLab.reduce((s, r) => s + (r.totalConduces || 0), 0);
            const labRecibidos = relacionesDelLab.reduce((s, r) => s + (r.conducesRecibidosNave || 0), 0);
            const labPendientes = relacionesDelLab.reduce((s, r) => s + (r.conducesPendientesNave || 0), 0);

            return (
              <div key={`${fecha}-${labName}`} className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-primary/20 bg-primary/[0.04] px-3.5 py-2">
                  <div className="flex items-center gap-2">
                    <div className="p-1.5 rounded-lg bg-primary/10 text-primary">
                      <FlaskConical className="h-4 w-4" />
                    </div>
                    <h3 className="text-sm font-bold text-primary tracking-wide uppercase">
                      {labName}
                    </h3>
                    <Badge variant="outline" className="text-[11px] bg-background">
                      {relacionesDelLab.length}{' '}
                      {relacionesDelLab.length === 1 ? 'relación' : 'relaciones'}
                    </Badge>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge variant="secondary" className="text-[11px]">
                      Total: {labTotal}
                    </Badge>
                    <Badge className="bg-green-100 text-green-700 hover:bg-green-100 text-[11px]">
                      Recibidos: {labRecibidos}
                    </Badge>
                    <Badge className="bg-orange-100 text-orange-700 hover:bg-orange-100 text-[11px]">
                      Pendientes: {labPendientes}
                    </Badge>
                  </div>
                </div>

                <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
                  {relacionesDelLab.map(relacion => {
              const totalFaltantes = relacion.conducesPendientesNave + relacion.conducesNoRecibidos;
              const isSending = sendingToLab === relacion.id;
              
              const faltantesCarga = relacion.conducesFaltantesCarga || [];

              return (
                <Card
                  key={relacion.id}
                  className={`transition-all hover:shadow-lg cursor-pointer ${
                    relacion.enviadoLaboratorio
                      ? 'border-blue-500 bg-blue-50/50 dark:bg-blue-900/20'
                      : relacion.esIncompleta
                        ? 'border-amber-500 bg-amber-50/40 dark:bg-amber-950/20'
                        : relacion.completado
                          ? 'border-green-500 bg-green-50/50 dark:bg-green-900/20'
                          : 'border-border'
                  }`}
                  onClick={() => setSelectedRelacion(relacion)}
                >
                  <CardHeader className="pb-3">
                    <div className="flex items-start justify-between">
                      <div className="flex-1 min-w-0">
                        <Badge
                          variant="outline"
                          className="mb-1.5 text-[10px] font-semibold border-primary/30 bg-primary/5 text-primary gap-1"
                        >
                          <FlaskConical className="h-2.5 w-2.5" />
                          {relacion.laboratorio || 'Sin laboratorio'}
                        </Badge>
                        <CardTitle className="text-lg">
                          Relación {relacion.relacion.nombre}
                        </CardTitle>
                        {relacion.relacion.descripcion && (
                          <p className="text-xs text-muted-foreground mt-1">
                            {relacion.relacion.descripcion}
                          </p>
                        )}
                      </div>
                      <div className="flex flex-col items-end gap-1">
                        {relacion.esIncompleta && (
                          <Badge className="bg-amber-500 hover:bg-amber-600 text-white text-xs gap-1">
                            <AlertTriangle className="h-3 w-3" />
                            Incompleta
                          </Badge>
                        )}
                        {relacion.enviadoLaboratorio && (
                          <Badge className="bg-blue-600 hover:bg-blue-700 text-xs">
                            Enviado
                          </Badge>
                        )}
                        {relacion.completado && !relacion.enviadoLaboratorio && !relacion.esIncompleta && (
                          <CheckCircle2 className="h-5 w-5 text-green-600 flex-shrink-0" />
                        )}
                        {totalFaltantes > 0 && !relacion.enviadoLaboratorio && (
                          <Badge variant="destructive" className="text-xs">
                            {totalFaltantes}
                          </Badge>
                        )}
                      </div>
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    {relacion.esIncompleta && (
                      <div className="rounded-lg border border-amber-400/70 bg-amber-100/70 dark:bg-amber-950/40 p-2.5 space-y-1.5">
                        <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-800 dark:text-amber-200">
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                          <span>
                            {faltantesCarga.length > 0
                              ? faltantesCarga.length === 1
                                ? 'Conduce faltante:'
                                : `Conduces faltantes (${faltantesCarga.length}):`
                              : 'Relación marcada incompleta'}
                          </span>
                        </div>
                        {faltantesCarga.length > 0 ? (
                          <div className="flex flex-wrap gap-1">
                            {faltantesCarga.map((num) => (
                              <Badge
                                key={num}
                                variant="destructive"
                                className="font-mono text-[11px] px-1.5 py-0"
                              >
                                {num}
                              </Badge>
                            ))}
                          </div>
                        ) : (
                          relacion.cantidadEsperada && (
                            <p className="text-[11px] text-amber-800/90 dark:text-amber-300">
                              Esperados: {relacion.cantidadEsperada} · Cargados: {relacion.totalConduces}
                            </p>
                          )
                        )}
                      </div>
                    )}
                    <div className="flex items-center justify-between">
                      <span className="text-sm text-muted-foreground flex items-center gap-2">
                        <Package className="h-4 w-4" />
                        Total
                      </span>
                      <span className="text-lg font-bold">
                        {relacion.totalConduces}
                      </span>
                    </div>

                    <div className="flex items-center justify-between">
                      <span className="text-sm text-muted-foreground flex items-center gap-2">
                        <TrendingUp className="h-4 w-4 text-green-600" />
                        Recibidos
                      </span>
                      <span className="text-lg font-semibold text-green-600">
                        {relacion.conducesRecibidosNave}
                      </span>
                    </div>

                    <div className="flex items-center justify-between">
                      <span className="text-sm text-muted-foreground flex items-center gap-2">
                        <Clock className="h-4 w-4 text-orange-500" />
                        Pendientes
                      </span>
                      <span className="text-lg font-semibold text-orange-500">
                        {relacion.conducesPendientesNave}
                      </span>
                    </div>

                    {relacion.conducesNoRecibidos > 0 && (
                      <div className="flex items-center justify-between">
                        <span className="text-sm text-muted-foreground flex items-center gap-2">
                          <AlertCircle className="h-4 w-4 text-destructive" />
                          No Recibidos
                        </span>
                        <span className="text-lg font-semibold text-destructive">
                          {relacion.conducesNoRecibidos}
                        </span>
                      </div>
                    )}

                    {/* Progress bar */}
                    <div className="pt-2">
                      <div className="w-full bg-gray-200 rounded-full h-2">
                        <div
                          className={`h-2 rounded-full transition-all ${
                            relacion.enviadoLaboratorio ? 'bg-blue-600' :
                            relacion.completado ? 'bg-green-600' : 'bg-primary'
                          }`}
                          style={{
                            width: `${
                              relacion.totalConduces > 0
                                ? ((relacion.conducesRecibidosNave + relacion.conducesNoRecibidos) / relacion.totalConduces) * 100
                                : 0
                            }%`
                          }}
                        />
                      </div>
                      <p className="text-xs text-center text-muted-foreground mt-1">
                        {relacion.totalConduces > 0
                          ? `${Math.round(
                              ((relacion.conducesRecibidosNave + relacion.conducesNoRecibidos) / relacion.totalConduces) * 100
                            )}%`
                          : '0%'}{' '}
                        completado
                      </p>
                    </div>

                    {/* Enviado a laboratorio badge or button */}
                    {relacion.enviadoLaboratorio ? (
                      <Badge className="w-full justify-center bg-blue-600 hover:bg-blue-700">
                        <Send className="h-3 w-3 mr-1" />
                        Enviado a Laboratorio
                      </Badge>
                    ) : relacion.completado ? (
                      <Button
                        variant="default"
                        size="sm"
                        className="w-full bg-blue-600 hover:bg-blue-700"
                        onClick={(e) => handleSendToLab(e, relacion)}
                        disabled={isSending}
                      >
                        {isSending ? (
                          <Loader2 className="h-4 w-4 animate-spin mr-1" />
                        ) : (
                          <Send className="h-4 w-4 mr-1" />
                        )}
                        Marcar como Enviado a Lab
                      </Button>
                    ) : (
                      <Badge variant="outline" className="w-full justify-center">
                        Pendiente de completar
                      </Badge>
                    )}
                  </CardContent>
                </Card>
              );
            })}
                </div>
              </div>
            );
          })}
        </div>
        );
      })}

      {remainingDatesCount > 0 && (
        <div className="flex items-center justify-center gap-3 pt-2">
          <Button
            variant="outline"
            onClick={() => setVisibleDatesCount((prev) => prev + DATES_STEP)}
          >
            Mostrar más fechas ({remainingDatesCount} restantes)
          </Button>
          <Button
            variant="ghost"
            onClick={() => setVisibleDatesCount(fechasOrdenadas.length)}
          >
            Ver todas
          </Button>
        </div>
      )}

      {selectedRelacion && (
        <PendingConducesDialog
          open={!!selectedRelacion}
          onOpenChange={(open) => !open && setSelectedRelacion(null)}
          relacion={{
            id: selectedRelacion.relacion.id,
            nombre: selectedRelacion.relacion.nombre,
            descripcion: selectedRelacion.relacion.descripcion
          }}
          fecha={selectedRelacion.fecha}
          region={selectedRelacion.region}
          conducesPendientes={selectedPendientes}
          conducesNoRecibidos={selectedRelacion.conducesNoRecibidosLista}
          conducesSinRelacion={selectedRelacion.conducesSinRelacion || []}
          conducesRecibidos={selectedRelacion.conducesRecibidosLista}
          esIncompleta={selectedRelacion.esIncompleta}
          conducesFaltantesCarga={selectedRelacion.conducesFaltantesCarga || []}
          cantidadEsperada={selectedRelacion.cantidadEsperada}
          notaIncompleta={selectedRelacion.notaIncompleta}
          onUpdate={() => {
            onUpdate();
            setSelectedRelacion(null);
          }}
        />
      )}
    </div>
  );
};

export default ControlConducesRelacionesGrid;
