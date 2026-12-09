import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { apiFetch } from '@/lib/apiClient';
import { Button } from '@/components/ui/button';
import {
  RefreshCw,
  AlertTriangle,
  Radio,
  Clock,
  LogIn,
} from 'lucide-react';
import {
  GpsCamion,
  GpsEstado,
  FlotaApiResponse,
  GPS_STATUS_META,
  GPS_STATUS_ORDER,
  formatEsDoTime,
} from './gpsTypes';
import { GpsFlotaMapa } from './GpsFlotaMapa';
import { GpsFlotaPanel } from './GpsFlotaPanel';
import { GpsVehiculoDock } from './GpsVehiculoDock';

const AUTO_REFRESH_MS = 15_000;

interface GpsMonitoreoViewProps {
  onLockRequired?: () => void;
  onViewRecorrido?: (deviceId: string | number) => void;
}

export const GpsMonitoreoView: React.FC<GpsMonitoreoViewProps> = ({
  onLockRequired,
  onViewRecorrido,
}) => {
  const { logout } = useAuth();
  const navigate = useNavigate();

  const [camiones, setCamiones] = useState<GpsCamion[]>([]);
  const [lastUpdated, setLastUpdated] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [authExpired, setAuthExpired] = useState<boolean>(false);

  const [searchQuery, setSearchQuery] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<GpsEstado | 'todos'>('todos');
  const [selectedId, setSelectedId] = useState<string | number | null>(null);
  const [focusRequest, setFocusRequest] = useState<{ id: string | number; seq: number } | null>(null);
  const [mobileExpanded, setMobileExpanded] = useState<boolean>(true);

  const isFetchingRef = useRef<boolean>(false);
  const isMountedRef = useRef<boolean>(true);

  const fetchFlota = useCallback(async (manual = false) => {
    if (isFetchingRef.current) return;
    isFetchingRef.current = true;
    if (manual) setIsRefreshing(true);

    try {
      const res = await apiFetch('/api/flota', {
        method: 'GET',
        credentials: 'include',
        cache: 'no-store',
        headers: {
          Accept: 'application/json',
        },
      });

      if (!isMountedRef.current) return;

      if (res.status === 401) {
        setAuthExpired(true);
        setErrorMessage('Tu sesión en el servidor expiró o no está activa. Inicia sesión nuevamente para consultar el GPS.');
        return;
      }

      if (res.status === 403) {
        onLockRequired?.();
        return;
      }

      const data = await res.json().catch(() => null);

      if (!res.ok) {
        setErrorMessage(
          data?.error || `Error de conexión con el servidor GPS (HTTP ${res.status}).`
        );
        return;
      }

      const list: GpsCamion[] = Array.isArray(data)
        ? data
        : Array.isArray((data as FlotaApiResponse)?.camiones)
        ? (data as FlotaApiResponse).camiones
        : [];

      setCamiones(list);
      setSelectedId((prev) => {
        if (prev !== null && list.some((c) => String(c.id) === String(prev))) {
          return prev;
        }
        const firstMoving = list.find((c) => c.estado === 'online');
        const firstEngine = list.find((c) => c.estado === 'engine');
        const firstAny = list[0];
        const picked = firstMoving || firstEngine || firstAny;
        return picked ? picked.id : null;
      });
      setLastUpdated(
        (!Array.isArray(data) && data?.actualizado) || new Date().toISOString()
      );
      setErrorMessage(null);
      setAuthExpired(false);
    } catch {
      if (!isMountedRef.current) return;
      setErrorMessage(
        'No se pudo conectar con /api/flota. Verificando conexión automáticamente cada 15 segundos...'
      );
    } finally {
      isFetchingRef.current = false;
      if (isMountedRef.current) {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    }
  }, []);

  // Carga inicial + auto-refresco cada 15 segundos
  useEffect(() => {
    isMountedRef.current = true;
    fetchFlota(false);

    const intervalId = window.setInterval(() => {
      fetchFlota(false);
    }, AUTO_REFRESH_MS);

    return () => {
      isMountedRef.current = false;
      window.clearInterval(intervalId);
    };
  }, [fetchFlota]);

  const countsByStatus = useMemo(() => {
    const counts: Record<GpsEstado, number> = {
      online: 0,
      engine: 0,
      ack: 0,
      offline: 0,
    };
    for (const c of camiones) {
      if (c.estado in counts) {
        counts[c.estado] += 1;
      } else {
        counts.offline += 1;
      }
    }
    return counts;
  }, [camiones]);

  const filteredCamiones = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const statusPriority: Record<GpsEstado, number> = {
      online: 0,
      engine: 1,
      ack: 2,
      offline: 3,
    };

    return camiones
      .filter((c) => {
        if (statusFilter !== 'todos' && c.estado !== statusFilter) return false;
        if (!q) return true;
        return (
          c.nombre.toLowerCase().includes(q) ||
          (c.chofer || '').toLowerCase().includes(q) ||
          (c.direccion || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        const diff = (statusPriority[a.estado] ?? 4) - (statusPriority[b.estado] ?? 4);
        if (diff !== 0) return diff;
        return a.nombre.localeCompare(b.nombre, 'es');
      });
  }, [camiones, searchQuery, statusFilter]);

  const handleSelectFromList = useCallback((camion: GpsCamion) => {
    setSelectedId(camion.id);
    setFocusRequest((prev) => ({ id: camion.id, seq: (prev?.seq || 0) + 1 }));
    // En móvil, colapsar la lista para mostrar inmediatamente el mapa debajo
    if (window.innerWidth < 1024) {
      setMobileExpanded(false);
    }
  }, []);

  const handleSelectFromMap = useCallback((id: string | number) => {
    setSelectedId(id);
  }, []);

  const selectedCamion = useMemo(
    () => camiones.find((c) => selectedId !== null && String(c.id) === String(selectedId)) || null,
    [camiones, selectedId]
  );

  const handleReLogin = () => {
    logout();
    navigate('/login', { replace: true, state: { from: { pathname: '/monitoreo' } } });
  };

  return (
    <div className="flex flex-col gap-2 lg:flex-1 lg:min-h-0">
      {/* Barra de resumen compacta (DESIGN_SYSTEM.md) */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-xl px-3 py-2 flex flex-wrap items-center justify-between gap-2 shadow-2xs shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-royal-blue text-royal-yellow flex items-center justify-center shadow-xs shrink-0">
            <Radio className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-sm font-bold text-slate-900 dark:text-slate-100 tracking-tight leading-none">
                Monitoreo GPS de Flota
              </h1>
              <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-medium bg-emerald-50 text-emerald-700 border border-emerald-200">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                En vivo · 15s
              </span>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1 mt-0.5">
              <Clock className="h-3 w-3 shrink-0" />
              <span>
                Última actualización:{' '}
                <strong className="font-semibold text-slate-700 dark:text-slate-200">
                  {lastUpdated ? formatEsDoTime(lastUpdated) : isLoading ? 'Cargando...' : 'Sin datos'}
                </strong>
              </span>
            </p>
          </div>
        </div>

        {/* Resumen rápido en línea + botón actualizar */}
        <div className="flex flex-wrap items-center gap-2 ml-auto">
          <div className="hidden md:flex items-center gap-3 bg-slate-50/90 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-700 rounded-full px-3 py-1 text-xs">
            <span className="text-slate-500">
              Total <strong className="text-slate-900 dark:text-white ml-0.5">{camiones.length}</strong>
            </span>
            {GPS_STATUS_ORDER.map((key) => {
              const meta = GPS_STATUS_META[key];
              return (
                <span key={key} className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-300">
                  <span className="w-2 h-2 rounded-full" style={{ backgroundColor: meta.color }} />
                  <strong className="text-slate-900 dark:text-white">{countsByStatus[key]}</strong>
                </span>
              );
            })}
          </div>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => fetchFlota(true)}
            disabled={isRefreshing}
            className="h-7 px-2.5 text-xs font-medium bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 mr-1.5 ${isRefreshing ? 'animate-spin' : ''}`} />
            Actualizar
          </Button>
        </div>
      </div>

      {/* Aviso visible de error de conexión o sesión expirada (sin romper la vista) */}
      {errorMessage && (
        <div
          role="alert"
          className="rounded-xl border border-amber-300 bg-amber-50 dark:bg-amber-950/40 dark:border-amber-800 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-900 dark:text-amber-200 shrink-0"
        >
          <div className="flex items-center gap-2 min-w-0">
            <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" />
            <span className="font-medium">{errorMessage}</span>
          </div>

          {authExpired ? (
            <Button
              type="button"
              size="sm"
              onClick={handleReLogin}
              className="h-7 px-3 text-xs bg-royal-blue text-white hover:bg-royal-blue/90"
            >
              <LogIn className="h-3.5 w-3.5 mr-1.5" />
              Iniciar sesión
            </Button>
          ) : (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => fetchFlota(true)}
              disabled={isRefreshing}
              className="h-7 px-2.5 text-xs border-amber-300 bg-white hover:bg-amber-100 text-amber-900"
            >
              Reintentar
            </Button>
          )}
        </div>
      )}

      {/* Layout responsive:
          - Móvil (< lg): Panel/Lista ARRIBA (colapsable) y Mapa DEBAJO
          - Escritorio (lg+): Mapa a la izquierda (8-9 cols) y Panel lateral a la derecha (4-3 cols) sin scroll de página */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-2.5 items-start lg:items-stretch lg:flex-1 lg:min-h-0">
        {/* Panel lateral / Lista (order-1 en móvil, order-2 en desktop) */}
        <div className="order-1 lg:order-2 lg:col-span-4 xl:col-span-3 w-full lg:h-full lg:min-h-0">
          <GpsFlotaPanel
            allCamiones={camiones}
            filteredCamiones={filteredCamiones}
            countsByStatus={countsByStatus}
            searchQuery={searchQuery}
            onSearchChange={setSearchQuery}
            statusFilter={statusFilter}
            onStatusFilterChange={setStatusFilter}
            selectedId={selectedId}
            onSelectTruck={handleSelectFromList}
            onViewRecorrido={onViewRecorrido}
            isLoading={isLoading}
            mobileExpanded={mobileExpanded}
            onToggleMobileExpanded={() => setMobileExpanded((prev) => !prev)}
          />
        </div>

        {/* Mapa principal + Tablero horizontal de velocidad, datos y 3 cámaras debajo */}
        <div className="order-2 lg:order-1 lg:col-span-8 xl:col-span-9 w-full lg:h-full lg:min-h-0 flex flex-col gap-2">
          <div className="flex-1 min-h-0">
            <GpsFlotaMapa
              camiones={filteredCamiones}
              selectedId={selectedId}
              focusRequest={focusRequest}
              onSelectTruck={handleSelectFromMap}
            />
          </div>
          <GpsVehiculoDock camion={selectedCamion} />
        </div>
      </div>
    </div>
  );
};
