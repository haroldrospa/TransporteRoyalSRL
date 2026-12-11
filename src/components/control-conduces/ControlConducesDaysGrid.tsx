import { useState, useMemo, useEffect } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Calendar,
  Package,
  TrendingUp,
  Clock,
  CheckCircle2,
  AlertTriangle,
  Send,
  ChevronRight,
  FolderOpen,
  FlaskConical,
} from 'lucide-react';
import type { RelacionConducesData } from '@/hooks/useControlConduces';
import {
  sortFechasSmart,
  getLocalTodayYMD,
  getLocalOffsetYMD,
  isAnomalousFutureDate,
} from '@/utils/controlConducesDateSort';

const INITIAL_VISIBLE_DAYS = 24;
const DAYS_STEP = 24;

interface ControlConducesDaysGridProps {
  relacionesPorFecha: Record<string, RelacionConducesData[]>;
  loading: boolean;
  hasDateFilter?: boolean;
  onClearDateFilter?: () => void;
  onSelectDay: (fecha: string) => void;
}

const ControlConducesDaysGrid = ({
  relacionesPorFecha,
  loading,
  hasDateFilter = false,
  onClearDateFilter,
  onSelectDay,
}: ControlConducesDaysGridProps) => {
  const [visibleDaysCount, setVisibleDaysCount] = useState(INITIAL_VISIBLE_DAYS);

  useEffect(() => {
    setVisibleDaysCount(INITIAL_VISIBLE_DAYS);
  }, [hasDateFilter]);

  const todayYMD = useMemo(() => getLocalTodayYMD(), []);
  const yesterdayYMD = useMemo(() => getLocalOffsetYMD(-1), []);

  const fechasOrdenadas = useMemo(
    () => sortFechasSmart(Object.keys(relacionesPorFecha || {})),
    [relacionesPorFecha]
  );

  const visibleFechas = useMemo(
    () => (hasDateFilter ? fechasOrdenadas : fechasOrdenadas.slice(0, visibleDaysCount)),
    [fechasOrdenadas, hasDateFilter, visibleDaysCount]
  );

  if (loading) {
    return (
      <div className="px-4 space-y-4">
        <Skeleton className="h-6 w-56" />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {[1, 2, 3, 4, 5, 6].map((i) => (
            <Skeleton key={i} className="h-48 rounded-xl" />
          ))}
        </div>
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

  const remainingDaysCount = fechasOrdenadas.length - visibleFechas.length;

  return (
    <div className="px-4 space-y-5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <FolderOpen className="h-4 w-4 text-primary" />
          <span>
            Selecciona un día para ver sus relaciones y escanear conduces
          </span>
        </div>
        <Badge variant="outline" className="shrink-0">
          {fechasOrdenadas.length} {fechasOrdenadas.length === 1 ? 'día' : 'días'}
        </Badge>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {visibleFechas.map((fecha) => {
          const relaciones = Array.isArray(relacionesPorFecha[fecha])
            ? relacionesPorFecha[fecha]
            : [];

          const parsedDate = fecha ? new Date(fecha + 'T00:00:00') : null;
          const isValidDate = Boolean(parsedDate && !isNaN(parsedDate.getTime()));
          const formattedTitle = isValidDate
            ? parsedDate!.toLocaleDateString('es-DO', {
                weekday: 'long',
                day: 'numeric',
                month: 'long',
                year: 'numeric',
              })
            : fecha || 'Sin fecha';

          const cleanFecha = fecha.trim().split('T')[0];
          const isToday = cleanFecha === todayYMD;
          const isYesterday = cleanFecha === yesterdayYMD;
          const isFutureAnomaly = isAnomalousFutureDate(cleanFecha);

          let totalConduces = 0;
          let recibidos = 0;
          let pendientes = 0;
          let noRecibidos = 0;
          let incompletasCount = 0;
          let faltantesCargaCount = 0;
          let allEnviados = relaciones.length > 0;
          let allCompletados = relaciones.length > 0;

          relaciones.forEach((rel) => {
            totalConduces += rel.totalConduces || 0;
            recibidos += rel.conducesRecibidosNave || 0;
            pendientes += rel.conducesPendientesNave || 0;
            noRecibidos += rel.conducesNoRecibidos || 0;
            if (rel.esIncompleta) {
              incompletasCount++;
              faltantesCargaCount += rel.conducesFaltantesCarga?.length || 0;
            }
            if (!rel.enviadoLaboratorio) allEnviados = false;
            if (!rel.completado) allCompletados = false;
          });

          const progressPct =
            totalConduces > 0
              ? Math.round(((recibidos + noRecibidos) / totalConduces) * 100)
              : 0;

          const labCountsMap = new Map<string, number>();
          relaciones.forEach((r) => {
            const lab = r.laboratorio || 'Sin laboratorio';
            labCountsMap.set(lab, (labCountsMap.get(lab) || 0) + 1);
          });
          const labCounts = Array.from(labCountsMap.entries()).sort((a, b) => b[1] - a[1]);

          const previewNombres = relaciones.slice(0, 4).map((r) => r.relacion.nombre);
          const extraRelaciones = Math.max(0, relaciones.length - previewNombres.length);

          return (
            <Card
              key={fecha || 'sin-fecha'}
              onClick={() => onSelectDay(fecha)}
              className={`group transition-all hover:shadow-lg cursor-pointer flex flex-col justify-between ${
                allEnviados
                  ? 'border-blue-500/70 bg-blue-50/30 dark:bg-blue-950/20'
                  : incompletasCount > 0
                    ? 'border-amber-500/80 bg-amber-50/30 dark:bg-amber-950/20'
                    : allCompletados
                      ? 'border-green-500/70 bg-green-50/30 dark:bg-green-950/20'
                      : isToday
                        ? 'border-primary/60 ring-1 ring-primary/15'
                        : 'border-border hover:border-primary/50'
              }`}
            >
              <CardHeader className="pb-3 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <div
                      className={`p-2 rounded-lg shrink-0 ${
                        isToday
                          ? 'bg-primary text-primary-foreground'
                          : 'bg-primary/10 text-primary'
                      }`}
                    >
                      <Calendar className="h-4 w-4" />
                    </div>
                    <div className="min-w-0">
                      <CardTitle className="text-base capitalize leading-tight truncate">
                        {formattedTitle}
                      </CardTitle>
                      <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                        {isToday && (
                          <Badge className="h-5 px-1.5 text-[10px] bg-primary text-primary-foreground">
                            Hoy
                          </Badge>
                        )}
                        {isYesterday && (
                          <Badge variant="secondary" className="h-5 px-1.5 text-[10px]">
                            Ayer
                          </Badge>
                        )}
                        {isFutureAnomaly && (
                          <Badge
                            variant="outline"
                            className="h-5 px-1.5 text-[10px] border-amber-400 text-amber-700 dark:text-amber-300"
                          >
                            Fecha futura
                          </Badge>
                        )}
                        <span className="text-xs text-muted-foreground">
                          {relaciones.length}{' '}
                          {relaciones.length === 1 ? 'relación' : 'relaciones'}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-col items-end gap-1 shrink-0">
                    {incompletasCount > 0 && (
                      <Badge className="bg-amber-500 hover:bg-amber-600 text-white text-[11px] gap-1">
                        <AlertTriangle className="h-3 w-3" />
                        {incompletasCount === 1
                          ? 'Incompleta'
                          : `${incompletasCount} incomp.`}
                      </Badge>
                    )}
                    {allEnviados ? (
                      <Badge className="bg-blue-600 text-white text-[11px] gap-1">
                        <Send className="h-3 w-3" />
                        Enviado
                      </Badge>
                    ) : allCompletados ? (
                      <CheckCircle2 className="h-5 w-5 text-green-600" />
                    ) : pendientes > 0 ? (
                      <Badge variant="destructive" className="text-[11px]">
                        {pendientes} pend.
                      </Badge>
                    ) : null}
                  </div>
                </div>
              </CardHeader>

              <CardContent className="space-y-3 pt-0">
                {/* Summary metrics */}
                <div className="grid grid-cols-3 gap-2 rounded-lg bg-muted/40 p-2.5 text-center">
                  <div>
                    <div className="flex items-center justify-center gap-1 text-[11px] text-muted-foreground">
                      <Package className="h-3 w-3" />
                      Total
                    </div>
                    <p className="text-base font-bold">{totalConduces}</p>
                  </div>
                  <div>
                    <div className="flex items-center justify-center gap-1 text-[11px] text-muted-foreground">
                      <TrendingUp className="h-3 w-3 text-green-600" />
                      Recib.
                    </div>
                    <p className="text-base font-semibold text-green-600">{recibidos}</p>
                  </div>
                  <div>
                    <div className="flex items-center justify-center gap-1 text-[11px] text-muted-foreground">
                      <Clock className="h-3 w-3 text-orange-500" />
                      Pend.
                    </div>
                    <p className="text-base font-semibold text-orange-500">{pendientes}</p>
                  </div>
                </div>

                {/* Laboratory breakdown pills */}
                {labCounts.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1">
                    {labCounts.map(([lab, count]) => (
                      <Badge
                        key={lab}
                        variant="outline"
                        className="text-[10px] font-semibold px-2 py-0.5 border-primary/30 bg-primary/5 text-primary gap-1"
                      >
                        <FlaskConical className="h-2.5 w-2.5" />
                        {lab} ({count})
                      </Badge>
                    ))}
                  </div>
                )}

                {/* Relation pills preview */}
                <div className="flex flex-wrap items-center gap-1">
                  {previewNombres.map((nombre, idx) => (
                    <Badge
                      key={`${nombre}-${idx}`}
                      variant="secondary"
                      className="text-[11px] font-medium px-2 py-0.5"
                    >
                      Rel. {nombre}
                    </Badge>
                  ))}
                  {extraRelaciones > 0 && (
                    <Badge variant="outline" className="text-[11px] px-2 py-0.5">
                      +{extraRelaciones} más
                    </Badge>
                  )}
                </div>

                {incompletasCount > 0 && faltantesCargaCount > 0 && (
                  <p className="text-xs text-amber-700 dark:text-amber-300 font-medium">
                    {faltantesCargaCount}{' '}
                    {faltantesCargaCount === 1
                      ? 'conduce faltante reportado'
                      : 'conduces faltantes reportados'}
                  </p>
                )}

                {/* Progress bar */}
                <div>
                  <div className="w-full bg-gray-200 dark:bg-muted rounded-full h-1.5">
                    <div
                      className={`h-1.5 rounded-full transition-all ${
                        allEnviados
                          ? 'bg-blue-600'
                          : allCompletados
                            ? 'bg-green-600'
                            : 'bg-primary'
                      }`}
                      style={{ width: `${progressPct}%` }}
                    />
                  </div>
                  <div className="flex items-center justify-between mt-1.5 text-xs">
                    <span className="text-muted-foreground">{progressPct}% completado</span>
                    <span className="font-medium text-primary inline-flex items-center gap-0.5 group-hover:translate-x-0.5 transition-transform">
                      Abrir día
                      <ChevronRight className="h-3.5 w-3.5" />
                    </span>
                  </div>
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>

      {remainingDaysCount > 0 && (
        <div className="flex items-center justify-center gap-3 pt-2">
          <Button
            variant="outline"
            onClick={() => setVisibleDaysCount((prev) => prev + DAYS_STEP)}
          >
            Mostrar más días ({remainingDaysCount} restantes)
          </Button>
          <Button
            variant="ghost"
            onClick={() => setVisibleDaysCount(fechasOrdenadas.length)}
          >
            Ver todos
          </Button>
        </div>
      )}
    </div>
  );
};

export default ControlConducesDaysGrid;
