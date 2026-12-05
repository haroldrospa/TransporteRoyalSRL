import React from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Button } from '@/components/ui/button';
import {
  Search,
  Truck,
  ChevronDown,
  ChevronUp,
  Gauge,
  Clock,
  User as UserIcon,
  X,
  Route,
} from 'lucide-react';
import {
  GpsCamion,
  GpsEstado,
  GPS_STATUS_META,
  GPS_STATUS_ORDER,
  formatEsDoTime,
} from './gpsTypes';

interface GpsFlotaPanelProps {
  allCamiones: GpsCamion[];
  filteredCamiones: GpsCamion[];
  countsByStatus: Record<GpsEstado, number>;
  searchQuery: string;
  onSearchChange: (val: string) => void;
  statusFilter: GpsEstado | 'todos';
  onStatusFilterChange: (status: GpsEstado | 'todos') => void;
  selectedId: string | number | null;
  onSelectTruck: (camion: GpsCamion) => void;
  onViewRecorrido?: (deviceId: string | number) => void;
  isLoading: boolean;
  mobileExpanded: boolean;
  onToggleMobileExpanded: () => void;
}

export const GpsFlotaPanel: React.FC<GpsFlotaPanelProps> = ({
  allCamiones,
  filteredCamiones,
  countsByStatus,
  searchQuery,
  onSearchChange,
  statusFilter,
  onStatusFilterChange,
  selectedId,
  onSelectTruck,
  onViewRecorrido,
  isLoading,
  mobileExpanded,
  onToggleMobileExpanded,
}) => {
  return (
    <Card className="border border-slate-200/90 dark:border-slate-800 shadow-sm flex flex-col bg-white dark:bg-slate-900 rounded-xl overflow-hidden lg:h-full lg:min-h-0">
      {/* Cabecera con total y toggle colapsable en móvil */}
      <CardHeader className="p-2.5 pb-2 border-b border-slate-100 dark:border-slate-800 space-y-2 shrink-0">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-7 h-7 rounded-lg bg-royal-blue text-royal-yellow flex items-center justify-center shrink-0">
              <Truck className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <CardTitle className="text-sm font-bold text-slate-900 dark:text-slate-100 leading-tight">
                Flota GPS ({allCamiones.length})
              </CardTitle>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {filteredCamiones.length === allCamiones.length
                  ? `${allCamiones.length} unidades monitoreadas`
                  : `Mostrando ${filteredCamiones.length} de ${allCamiones.length}`}
              </p>
            </div>
          </div>

          {/* Botón colapsar/expandir solo en móvil */}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onToggleMobileExpanded}
            className="lg:hidden h-7 px-2.5 text-xs font-medium border-slate-200 text-slate-700 bg-slate-50 hover:bg-slate-100"
          >
            {mobileExpanded ? (
              <>
                <ChevronUp className="h-3.5 w-3.5 mr-1" />
                Ocultar lista
              </>
            ) : (
              <>
                <ChevronDown className="h-3.5 w-3.5 mr-1" />
                Ver lista
              </>
            )}
          </Button>
        </div>

        {/* Contadores por estado (píldoras horizontales clicables según DESIGN_SYSTEM.md) */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => onStatusFilterChange('todos')}
            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium border transition-colors ${
              statusFilter === 'todos'
                ? 'bg-royal-blue hover:bg-royal-blue/90 text-white border-royal-blue shadow-xs'
                : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100 dark:bg-slate-800 dark:text-slate-200 dark:border-slate-700'
            }`}
          >
            <span>Todos</span>
            <span className={`font-bold ${statusFilter === 'todos' ? 'text-royal-yellow' : 'text-slate-500'}`}>
              {allCamiones.length}
            </span>
          </button>

          {GPS_STATUS_ORDER.map((estadoKey) => {
            const meta = GPS_STATUS_META[estadoKey];
            const isActive = statusFilter === estadoKey;
            const count = countsByStatus[estadoKey] || 0;

            return (
              <button
                key={estadoKey}
                type="button"
                onClick={() => onStatusFilterChange(isActive ? 'todos' : estadoKey)}
                className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium border transition-colors ${
                  isActive
                    ? 'bg-slate-900 hover:bg-slate-800 text-white border-slate-900 shadow-xs'
                    : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100 dark:bg-slate-800 dark:text-slate-200 dark:border-slate-700'
                }`}
                title={`Filtrar por: ${meta.label}`}
              >
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: meta.color }}
                />
                <span>{meta.shortLabel}</span>
                <span className={`font-bold ${isActive ? 'text-white/90' : 'text-slate-500'}`}>
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Contenido colapsable en móvil: Buscador + Leyenda */}
        <div className={`${mobileExpanded ? 'block' : 'hidden'} lg:block space-y-2.5 pt-0.5`}>
          {/* Buscador por nombre */}
          <div className="relative">
            <Search className="h-3.5 w-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <Input
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Buscar camión por nombre o chofer..."
              className="h-8 text-xs pl-8 pr-7 bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700 rounded-lg placeholder:text-slate-400"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => onSearchChange('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 bg-transparent hover:bg-transparent p-0.5"
                aria-label="Limpiar búsqueda"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          {/* Leyenda de colores */}
          <div className="bg-slate-50/80 dark:bg-slate-800/40 border border-slate-200/70 dark:border-slate-800 rounded-lg px-2.5 py-1.5">
            <div className="grid grid-cols-2 gap-x-2 gap-y-1 text-[11px] text-slate-600 dark:text-slate-300">
              {GPS_STATUS_ORDER.map((estadoKey) => {
                const meta = GPS_STATUS_META[estadoKey];
                return (
                  <div key={estadoKey} className="flex items-center gap-1.5 min-w-0">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0 border border-white shadow-2xs"
                      style={{ backgroundColor: meta.color }}
                    />
                    <span className="truncate">{meta.label}</span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </CardHeader>

      {/* Lista de camiones (colapsable en móvil, siempre visible en desktop) */}
      <CardContent className={`p-2 flex-1 min-h-0 ${mobileExpanded ? 'flex flex-col' : 'hidden'} lg:flex lg:flex-col`}>
        <ScrollArea className="h-[290px] sm:h-[340px] lg:h-full lg:min-h-0 lg:flex-1 pr-2">
          <div className="space-y-1.5">
            {isLoading && allCamiones.length === 0 ? (
              <div className="space-y-2 p-1">
                {[1, 2, 3, 4, 5].map((i) => (
                  <div
                    key={i}
                    className="p-2.5 rounded-xl border border-slate-100 dark:border-slate-800 animate-pulse space-y-2"
                  >
                    <div className="flex items-center justify-between">
                      <div className="h-4 w-36 bg-slate-200 dark:bg-slate-700 rounded" />
                      <div className="h-4 w-14 bg-slate-200 dark:bg-slate-700 rounded-full" />
                    </div>
                    <div className="h-3 w-48 bg-slate-100 dark:bg-slate-800 rounded" />
                  </div>
                ))}
              </div>
            ) : filteredCamiones.length === 0 ? (
              <div className="py-10 text-center text-xs text-slate-400">
                No se encontraron camiones con el filtro actual.
              </div>
            ) : (
              filteredCamiones.map((camion) => {
                const meta = GPS_STATUS_META[camion.estado] || GPS_STATUS_META.offline;
                const isSelected = selectedId !== null && String(selectedId) === String(camion.id);

                return (
                  <div
                    key={String(camion.id)}
                    role="button"
                    tabIndex={0}
                    onClick={() => onSelectTruck(camion)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onSelectTruck(camion);
                      }
                    }}
                    className={`p-2.5 rounded-xl border transition-all cursor-pointer select-none ${
                      isSelected
                        ? 'border-royal-blue bg-blue-50/50 dark:bg-blue-950/30 ring-1 ring-royal-blue/30 shadow-xs'
                        : 'border-slate-100 dark:border-slate-800 bg-white dark:bg-slate-800/40 hover:border-slate-300 dark:hover:border-slate-700 hover:bg-slate-50/70'
                    }`}
                  >
                    {/* Fila superior: estado + nombre + velocidad */}
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                            camion.estado === 'online' ? 'animate-pulse' : ''
                          }`}
                          style={{ backgroundColor: meta.color }}
                        />
                        <span className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                          {camion.nombre}
                        </span>
                      </div>

                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold border shrink-0 ${meta.bgSoft} ${meta.textColor} ${meta.borderColor}`}
                      >
                        <Gauge className="h-2.5 w-2.5" />
                        {camion.velocidad} km/h
                      </span>
                    </div>

                    {/* Fila intermedia: chofer y estado */}
                    <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                      <span className="inline-flex items-center gap-1 truncate">
                        <UserIcon className="h-3 w-3 shrink-0 opacity-70" />
                        <span className="truncate">{camion.chofer || 'Sin chofer asignado'}</span>
                      </span>
                      <span className="shrink-0 font-medium text-slate-600 dark:text-slate-300">
                        {meta.label}
                      </span>
                    </div>

                    {/* Fila inferior: tiempo detenido / última actualización + botón Recorrido */}
                    <div className="mt-1 flex items-center justify-between gap-2 text-[10px] text-slate-400">
                      <span className="truncate">
                        {camion.detenido ? `Detenido: ${camion.detenido}` : camion.direccion || 'En operación'}
                      </span>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span className="inline-flex items-center gap-1">
                          <Clock className="h-2.5 w-2.5" />
                          {formatEsDoTime(camion.actualizado)}
                        </span>
                        {onViewRecorrido && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onViewRecorrido(camion.id);
                            }}
                            className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-royal-blue/10 text-royal-blue dark:text-royal-yellow hover:bg-royal-blue hover:text-white font-semibold transition-colors cursor-pointer"
                            title="Ver recorrido y entregas del día"
                          >
                            <Route className="h-2.5 w-2.5" />
                            <span>Ruta</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </ScrollArea>
      </CardContent>
    </Card>
  );
};
