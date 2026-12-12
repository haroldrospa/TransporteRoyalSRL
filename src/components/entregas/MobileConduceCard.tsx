import React, { memo, useCallback } from 'react';
import { Conduce } from '@/types/conduces';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { MapPin, CheckCircle, AlertCircle, Package, Clock, Navigation } from 'lucide-react';
import { LazyTransitTimeDisplay } from './LazyTransitTimeDisplay';
import { calculateTransitTime } from '@/utils/time/transitTime';
import { useAuth } from '@/contexts/AuthContext';
import { isAdministrator } from '@/utils/userPermissions';
import { useData } from '@/contexts/DataContext';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

import { formatDistance } from '@/utils/geo/distanceUtils';

interface MobileConduceCardProps {
  conduce: Conduce;
  type: 'pending' | 'completed' | 'returned';
  isSubmitting: boolean;
  onDelivery: (conduce: Conduce) => void;
  onReturn: (conduce: Conduce) => void;
  openGoogleMaps: (ubicacion: string | undefined, clienteNombre?: string) => void;
  showDetails?: (conduce: Conduce) => void;
  renderStatusBadge: (estado: string) => JSX.Element;
  onUpdateRoute?: (conduceId: string, newRoute: string) => Promise<boolean>;
  distanceKm?: number | null;
  isNearest?: boolean;
}

export const MobileConduceCard = memo(({
  conduce,
  type,
  isSubmitting,
  onDelivery,
  onReturn,
  openGoogleMaps,
  showDetails,
  renderStatusBadge,
  onUpdateRoute,
  distanceKm,
  isNearest = false
}: MobileConduceCardProps) => {
  const { user } = useAuth();
  const { updateConduce, getClienteByNumero } = useData();
  const isAdmin = isAdministrator(user);
  const resolvedUbicacion = getClienteByNumero(conduce.numeroCliente)?.ubicacion || conduce.ubicacion;

  const handleDeliveryClick = useCallback(() => {
    onDelivery(conduce);
  }, [conduce, onDelivery]);

  const handleReturnClick = useCallback(() => {
    onReturn(conduce);
  }, [conduce, onReturn]);

  const handleMapClick = useCallback(() => {
    openGoogleMaps(resolvedUbicacion, conduce.razonSocial);
  }, [resolvedUbicacion, conduce.razonSocial, openGoogleMaps]);

  const handleDetailsClick = useCallback(() => {
    showDetails?.(conduce);
  }, [conduce, showDetails]);

  const getStatusAccent = () => {
    if (conduce.estado === 'En tránsito') {
      const transitInfo = calculateTransitTime(conduce.fechaEntrega);
      switch (transitInfo.status) {
        case 'normal':
          return { bar: 'bg-emerald-500', border: 'border-slate-200/90 dark:border-white/[0.08]' };
        case 'warning':
          return { bar: 'bg-royal-yellow', border: 'border-amber-200/90 dark:border-royal-yellow/35' };
        case 'expired':
          return { bar: 'bg-rose-500', border: 'border-rose-200/90 dark:border-rose-500/35' };
        default:
          return { bar: 'bg-royal-blue', border: 'border-slate-200/90 dark:border-white/[0.08]' };
      }
    }
    if (type === 'pending' && conduce.prioridad) {
      return { bar: 'bg-royal-yellow', border: 'border-amber-300/90 dark:border-royal-yellow/40' };
    }
    if (type === 'completed') {
      return { bar: 'bg-emerald-500', border: 'border-emerald-200/80 dark:border-emerald-500/35' };
    }
    if (type === 'returned') {
      return { bar: 'bg-orange-500', border: 'border-orange-200/80 dark:border-orange-500/35' };
    }
    return { bar: 'bg-royal-blue', border: 'border-slate-200/90 dark:border-white/[0.08]' };
  };

  const accent = getStatusAccent();

  return (
    <Card
      className={`relative overflow-hidden rounded-2xl bg-white dark:bg-[#161922] border transition-all duration-150 ${
        isNearest
          ? 'border-royal-blue/35 dark:border-royal-yellow/50 ring-2 ring-royal-yellow/70 shadow-md'
          : `${accent.border} shadow-xs hover:shadow-sm`
      }`}
    >
      {/* Barra superior de marca para la farmacia más cercana */}
      {isNearest && distanceKm !== undefined && distanceKm !== null ? (
        <div className="bg-royal-blue px-3 py-1.5 flex items-center justify-between gap-2">
          <span className="flex items-center gap-1.5 text-[10px] font-bold tracking-wide uppercase text-white">
            <span className="h-1.5 w-1.5 rounded-full bg-royal-yellow animate-pulse shrink-0" />
            Farmacia más cercana a ti
          </span>
          <span className="inline-flex items-center gap-1 rounded-full bg-royal-yellow text-royal-blue px-2 py-0.5 text-[10px] font-extrabold shrink-0">
            <MapPin className="h-2.5 w-2.5 shrink-0" />
            {formatDistance(distanceKm)}
          </span>
        </div>
      ) : (
        /* Línea sutil superior de urgencia / estado */
        <div className={`h-1 w-full ${accent.bar}`} />
      )}

      <div className="p-2.5 space-y-2">
        {/* Fila 1: Nombre de la farmacia + Badge de Bultos */}
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 flex-wrap">
              <h4 className="font-bold text-sm leading-tight text-royal-blue dark:text-white truncate">
                {conduce.razonSocial || 'Sin razón social'}
              </h4>
              {conduce.prioridad && type === 'pending' && (
                <Badge className="text-[9px] font-bold bg-royal-yellow/20 text-amber-800 dark:text-royal-yellow border border-royal-yellow/60 px-1.5 py-0 rounded-full hover:bg-royal-yellow/25">
                  Prioridad
                </Badge>
              )}
            </div>
            <div className="flex items-center gap-1 text-[11px] text-slate-500 dark:text-zinc-400 mt-0.5 truncate">
              <MapPin className="h-3 w-3 text-royal-gold dark:text-royal-yellow shrink-0" />
              <span className="font-medium text-slate-600 dark:text-zinc-300 truncate">{conduce.ciudad || 'Sin ciudad'}</span>
              <span className="text-slate-300 dark:text-zinc-600">•</span>
              <span className="shrink-0">ID {conduce.numeroCliente}</span>
            </div>
          </div>

          {/* Pill compacto de Bultos */}
          <div className="flex items-center gap-1 bg-royal-blue dark:ring-1 dark:ring-royal-yellow/30 text-white rounded-lg px-2 py-1 shadow-xs shrink-0">
            <Package className="h-3.5 w-3.5 text-royal-yellow shrink-0" />
            <span className="font-extrabold text-sm leading-none">{conduce.cantidadBultos}</span>
            <span className="text-[9px] font-medium text-white/75 leading-none">
              {conduce.cantidadBultos === 1 ? 'bulto' : 'bultos'}
            </span>
          </div>
        </div>

        {/* Fila 2: Número de Conduce bien grande + Factura al lado + Ruta en una sola línea */}
        <div className="flex items-center justify-between gap-2 rounded-xl bg-royal-light dark:bg-[#0D1017] border border-royal-blue/15 dark:border-white/[0.07] px-2.5 py-2">
          <div className="min-w-0 flex-1 flex items-baseline gap-2 flex-wrap">
            <span className="text-2xl font-black tracking-tight text-royal-blue dark:text-white font-mono leading-none">
              {conduce.numeroConduce}
            </span>
            {conduce.numeroFactura && (
              <span className="text-[11px] text-slate-400 dark:text-zinc-400 font-mono leading-none whitespace-nowrap">
                Fact. {conduce.numeroFactura}
              </span>
            )}
            {isAdmin && conduce.laboratorio && (
              <Badge
                variant={conduce.laboratorio === 'LAM' ? 'default' : 'secondary'}
                className={`text-[9px] font-bold px-1.5 py-0 rounded-full shrink-0 self-center ${
                  conduce.laboratorio === 'LAM'
                    ? 'bg-royal-blue text-white dark:ring-1 dark:ring-white/15'
                    : 'bg-slate-200/80 dark:bg-white/10 text-slate-700 dark:text-zinc-200'
                }`}
              >
                {conduce.laboratorio}
              </Badge>
            )}
          </div>

          {/* Selector de Ruta compacto */}
          <div className="shrink-0" onClick={(e) => e.stopPropagation()}>
            <Select
              value={(conduce.ruta ?? '0').trim() || '0'}
              onValueChange={async (val) => {
                if (onUpdateRoute) {
                  await onUpdateRoute(conduce.id, val);
                } else {
                  await updateConduce(conduce.id, { ruta: val });
                }
              }}
            >
              <SelectTrigger className="h-7 w-[72px] text-[11px] font-bold text-royal-blue dark:text-zinc-100 border-slate-200 dark:border-white/10 bg-white dark:bg-[#1B202C] rounded-lg px-2 py-0 shadow-2xs">
                <SelectValue placeholder="Ruta" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="0">Ruta 0</SelectItem>
                <SelectItem value="1">Ruta 1</SelectItem>
                <SelectItem value="2">Ruta 2</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>

        {/* Fila 3: Estado, Tiempo en tránsito y Distancia */}
        <div className="flex items-center justify-between gap-1.5 flex-wrap">
          <div className="flex items-center gap-1.5 flex-wrap">
            {renderStatusBadge(conduce.estado)}
            <LazyTransitTimeDisplay
              fechaEntrega={conduce.fechaEntrega}
              estado={conduce.estado}
            />
          </div>

          {!isNearest && distanceKm !== undefined && distanceKm !== null && (
            <span className="inline-flex items-center gap-1 rounded-full bg-royal-blue/[0.06] dark:bg-white/[0.06] text-royal-blue dark:text-zinc-200 border border-royal-blue/15 dark:border-white/10 font-semibold text-[10px] py-0.5 px-2 shrink-0">
              <MapPin className="h-2.5 w-2.5 text-royal-gold dark:text-royal-yellow shrink-0" />
              {formatDistance(distanceKm)}
            </span>
          )}
        </div>

        {/* Fila 4: Acciones en una sola fila (Entregar + Devolver + Mapa) */}
        {type === 'pending' ? (
          <div className="flex items-center gap-1.5">
            <Button
              size="sm"
              className="flex-1 bg-emerald-600 hover:bg-emerald-700 text-white h-9 rounded-xl text-xs font-bold shadow-xs"
              onClick={handleDeliveryClick}
              disabled={isSubmitting}
            >
              <CheckCircle className="h-4 w-4 mr-1.5 shrink-0" />
              Entregar
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="text-amber-700 dark:text-amber-300 border-amber-300/90 dark:border-amber-500/35 bg-amber-50/40 dark:bg-amber-500/10 hover:bg-amber-50 dark:hover:bg-amber-500/20 hover:text-amber-800 dark:hover:text-amber-200 h-9 px-3 rounded-xl text-xs font-bold shrink-0"
              onClick={handleReturnClick}
              disabled={isSubmitting}
            >
              <AlertCircle className="h-3.5 w-3.5 mr-1 shrink-0" />
              Devolver
            </Button>
            {resolvedUbicacion && (
              <Button
                size="icon"
                variant="ghost"
                className="h-9 w-9 rounded-xl bg-royal-blue/[0.08] dark:bg-royal-blue hover:bg-royal-blue/15 dark:hover:bg-[#122D5C] text-royal-blue dark:text-royal-yellow border border-royal-blue/20 dark:border-royal-yellow/30 shrink-0"
                onClick={handleMapClick}
                title="Ver ubicación en mapa"
                aria-label="Ver ubicación en mapa"
              >
                <Navigation className="h-4 w-4" />
              </Button>
            )}
          </div>
        ) : type === 'completed' && showDetails ? (
          <Button
            size="sm"
            variant="outline"
            className="w-full h-9 rounded-xl text-xs font-semibold border-royal-blue/20 dark:border-white/15 text-royal-blue dark:text-zinc-200 hover:bg-royal-blue/5 dark:hover:bg-white/5"
            onClick={handleDetailsClick}
          >
            Ver detalles de entrega
          </Button>
        ) : (
          <div className="text-xs text-slate-600 dark:text-zinc-300 italic p-2 bg-royal-light dark:bg-[#0D1017] rounded-xl border border-slate-100 dark:border-white/[0.07]">
            {conduce.nota || 'Sin información adicional'}
          </div>
        )}
      </div>
    </Card>
  );
});

MobileConduceCard.displayName = 'MobileConduceCard';
