import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { Conduce } from '@/types/conduces';
import { Cliente } from '@/types/cliente';
import { 
  Coordinates, 
  calculateDistanceKm, 
  formatDistance, 
  getConduceCoordinates 
} from '@/utils/geo/distanceUtils';
import { calculateTransitTime } from '@/utils/time/transitTime';
import { toast } from '@/hooks/use-toast';

/**
 * Devuelve las horas efectivas de vencimiento/tránsito para ordenar del más vencido al más reciente.
 * Los conduces futuros ("Inicia en Xh Ym") reciben valor negativo para quedar al final.
 */
const getOverdueHours = (conduce: Conduce): number => {
  const info = calculateTransitTime(conduce.fechaEntrega, conduce.numeroCliente);
  if (info.displayText.startsWith('Inicia en')) {
    return -info.totalHours;
  }
  return info.totalHours;
};

const LAST_GPS_STORAGE_KEY = 'last_known_driver_gps';
const LAST_GPS_MAX_AGE_MS = 15 * 60 * 1000; // 15 minutos

const readCachedLocation = (): Coordinates | null => {
  try {
    const raw = localStorage.getItem(LAST_GPS_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (
      typeof parsed?.lat === 'number' &&
      typeof parsed?.lon === 'number' &&
      typeof parsed?.ts === 'number' &&
      Date.now() - parsed.ts < LAST_GPS_MAX_AGE_MS
    ) {
      return { lat: parsed.lat, lon: parsed.lon };
    }
  } catch {
    // ignorar errores de storage
  }
  return null;
};

const saveCachedLocation = (coords: Coordinates) => {
  try {
    localStorage.setItem(
      LAST_GPS_STORAGE_KEY,
      JSON.stringify({ lat: coords.lat, lon: coords.lon, ts: Date.now() })
    );
  } catch {
    // ignorar errores de storage
  }
};

interface UseConduceProximityOptions {
  conduces: Conduce[];
  getClienteByNumero: (numeroCliente: string) => Cliente | null | undefined;
  defaultSortByProximity?: boolean;
}

export interface NearestClientInfo {
  conduce: Conduce;
  distanceKm: number;
  formattedDistance: string;
}

export const useConduceProximity = ({
  conduces,
  getClienteByNumero,
  defaultSortByProximity = true
}: UseConduceProximityOptions) => {
  const [userLocation, setUserLocation] = useState<Coordinates | null>(() => readCachedLocation());
  const [isLoadingGps, setIsLoadingGps] = useState<boolean>(false);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [sortByProximity, setSortByProximity] = useState<boolean>(defaultSortByProximity);
  const watchIdRef = useRef<number | null>(null);

  const applyLocation = useCallback((position: GeolocationPosition, notify = false) => {
    const coords: Coordinates = {
      lat: position.coords.latitude,
      lon: position.coords.longitude
    };
    setUserLocation(coords);
    saveCachedLocation(coords);
    setIsLoadingGps(false);
    setGpsError(null);

    if (notify) {
      toast({
        title: "Ubicación GPS actualizada",
        description: "Mostrando primero la farmacia más cercana a ti.",
      });
    }
  }, []);

  // Solicitar ubicación GPS del usuario (con fallback automático si falla alta precisión)
  const requestGpsLocation = useCallback((silent = false) => {
    if (typeof window !== 'undefined' && !window.isSecureContext) {
      const errorMsg = 'El GPS requiere HTTPS o localhost para detectar tu ubicación.';
      setGpsError(errorMsg);
      setIsLoadingGps(false);
      if (!silent) {
        toast({
          title: "GPS bloqueado por conexión",
          description: errorMsg,
          variant: "destructive"
        });
      }
      return;
    }

    if (!navigator.geolocation) {
      setGpsError('La geolocalización no es compatible con este dispositivo o navegador.');
      if (!silent) {
        toast({
          title: "GPS no disponible",
          description: "Tu navegador no soporta geolocalización.",
          variant: "destructive"
        });
      }
      return;
    }

    setIsLoadingGps(true);
    setGpsError(null);

    const handleFinalError = (error: GeolocationPositionError) => {
      setIsLoadingGps(false);
      let errorMsg = 'No se pudo obtener tu ubicación actual.';
      if (error.code === 1) {
        errorMsg = 'Permiso de GPS denegado. Activa la ubicación en tu navegador.';
      } else if (error.code === 2) {
        errorMsg = 'Ubicación no disponible. Verifica que el GPS o ubicación del dispositivo esté encendido.';
      } else if (error.code === 3) {
        errorMsg = 'Tiempo de espera agotado buscando señal GPS.';
      }
      setGpsError(errorMsg);
      if (!silent) {
        toast({
          title: "Error de GPS",
          description: errorMsg,
          variant: "destructive"
        });
      }
    };

    navigator.geolocation.getCurrentPosition(
      (position) => applyLocation(position, !silent),
      (error) => {
        // Si falló alta precisión por timeout o señal no disponible, reintentar con ubicación de red/Wi-Fi
        if (error.code === 2 || error.code === 3) {
          navigator.geolocation.getCurrentPosition(
            (position) => applyLocation(position, !silent),
            handleFinalError,
            {
              enableHighAccuracy: false,
              timeout: 12000,
              maximumAge: 120000
            }
          );
          return;
        }
        handleFinalError(error);
      },
      {
        enableHighAccuracy: true,
        timeout: 8000,
        maximumAge: 30000
      }
    );
  }, [applyLocation]);

  // Solicitar ubicación automáticamente al montar y mantenerla actualizada mientras se mueve
  useEffect(() => {
    requestGpsLocation(true);

    if (typeof window !== 'undefined' && window.isSecureContext && navigator.geolocation) {
      watchIdRef.current = navigator.geolocation.watchPosition(
        (position) => {
          applyLocation(position, false);
        },
        () => {
          // El error ya lo maneja requestGpsLocation sin sobrescribir una ubicación válida
        },
        {
          enableHighAccuracy: false,
          timeout: 20000,
          maximumAge: 15000
        }
      );
    }

    return () => {
      if (watchIdRef.current !== null && navigator.geolocation) {
        navigator.geolocation.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }
    };
  }, [requestGpsLocation, applyLocation]);

  // Mapa de distancias por conduce ID (en km)
  const distancesMap = useMemo(() => {
    const map = new Map<string, number>();
    if (!userLocation) return map;

    conduces.forEach(conduce => {
      const clientCoords = getConduceCoordinates(conduce, getClienteByNumero);
      if (clientCoords) {
        const dist = calculateDistanceKm(
          userLocation.lat,
          userLocation.lon,
          clientCoords.lat,
          clientCoords.lon
        );
        map.set(conduce.id, dist);
      }
    });

    return map;
  }, [conduces, userLocation, getClienteByNumero]);

  // Mapa de horas de vencimiento/tránsito por conduce ID
  const overdueHoursMap = useMemo(() => {
    const map = new Map<string, number>();
    conduces.forEach(conduce => {
      map.set(conduce.id, getOverdueHours(conduce));
    });
    return map;
  }, [conduces]);

  // Conduce más cercano (si la misma farmacia más cercana tiene varios, elegir el más vencido)
  const nearestClient = useMemo<NearestClientInfo | null>(() => {
    if (distancesMap.size === 0) return null;

    let minDistance = Infinity;
    let bestOverdue = -Infinity;
    let closestConduce: Conduce | null = null;

    conduces.forEach(conduce => {
      const dist = distancesMap.get(conduce.id);
      if (dist === undefined) return;
      const overdue = overdueHoursMap.get(conduce.id) ?? 0;

      if (
        dist < minDistance - 0.001 ||
        (Math.abs(dist - minDistance) <= 0.001 && overdue > bestOverdue)
      ) {
        minDistance = dist;
        bestOverdue = overdue;
        closestConduce = conduce;
      }
    });

    if (closestConduce && minDistance !== Infinity) {
      return {
        conduce: closestConduce,
        distanceKm: minDistance,
        formattedDistance: formatDistance(minDistance)
      };
    }

    return null;
  }, [conduces, distancesMap, overdueHoursMap]);

  // Total de conduces que tienen coordenadas GPS válidas
  const totalWithGps = useMemo(() => {
    return distancesMap.size;
  }, [distancesMap]);

  // Orden: #1 el conduce más cercano; debajo, del más vencido (más horas en tránsito) al más reciente
  const sortedConduces = useMemo(() => {
    const result = [...conduces];
    const nearestId = sortByProximity && userLocation ? nearestClient?.conduce.id : undefined;

    result.sort((a, b) => {
      // 1. El primer conduce siempre es el más cercano a ti
      if (nearestId) {
        if (a.id === nearestId && b.id !== nearestId) return -1;
        if (b.id === nearestId && a.id !== nearestId) return 1;
      }

      // 2. El resto se ordena del más vencido (más tiempo transcurrido) al menos vencido
      const overdueA = overdueHoursMap.get(a.id) ?? 0;
      const overdueB = overdueHoursMap.get(b.id) ?? 0;
      if (Math.abs(overdueB - overdueA) > 0.001) {
        return overdueB - overdueA;
      }

      // 3. Desempate: el más cercano primero si hay GPS
      const distA = distancesMap.get(a.id);
      const distB = distancesMap.get(b.id);
      if (distA !== undefined && distB !== undefined && Math.abs(distA - distB) > 0.001) {
        return distA - distB;
      }
      if (distA !== undefined && distB === undefined) return -1;
      if (distA === undefined && distB !== undefined) return 1;

      return (a.numeroConduce || '').localeCompare(b.numeroConduce || '');
    });

    return result;
  }, [conduces, sortByProximity, userLocation, nearestClient, overdueHoursMap, distancesMap]);

  return {
    userLocation,
    isLoadingGps,
    gpsError,
    requestGpsLocation,
    sortByProximity,
    setSortByProximity,
    distancesMap,
    nearestClient,
    totalWithGps,
    sortedConduces
  };
};
