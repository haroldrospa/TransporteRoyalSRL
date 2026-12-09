import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { apiFetch } from '@/lib/apiClient';
import { supabase } from '@/integrations/supabase/client';
import { normalizeTruckCode, isTruckWarehouse } from '@/utils/trucksByRegion';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Progress } from '@/components/ui/progress';
import {
  Route,
  RefreshCw,
  Calendar,
  Truck,
  PackageCheck,
  Clock,
  MapPin,
  AlertTriangle,
  LogIn,
  Navigation,
  Gauge,
  CheckCircle2,
  XCircle,
  Package,
  Loader2,
} from 'lucide-react';
import {
  GpsCamion,
  FlotaApiResponse,
  GpsRecorridoApiResponse,
  GpsRecorridoPunto,
  RecorridoEntregaMarker,
  extractTruckCodeFromDeviceName,
  getTodayRdIsoDate,
  formatRawRdTime,
  formatEsDoTime,
} from './gpsTypes';
import { GpsRecorridoMapa } from './GpsRecorridoMapa';

interface GpsRecorridoViewProps {
  initialDeviceId?: string | number | null;
  onLockRequired?: () => void;
}

interface DayConduceItem {
  id: string;
  numeroConduce: string;
  numeroFactura: string;
  numeroCliente: string;
  razonSocial: string;
  ciudad: string;
  laboratorio: string;
  encomendado: string;
  estado: 'Entregado' | 'En tránsito' | 'Devuelto';
  cantidadBultos: number;
  cantidadEntregados: number;
  horaEntregaExacta: string | null;
  fechaEntrega: string | null;
  nota: string | null;
}

interface DriverDaySummary {
  truckCode: string;
  conducesEntregados: number;
  bultosEntregados: number;
  conducesPendientes: number;
  bultosPendientes: number;
  conducesDevueltos: number;
  bultosDevueltos: number;
}

function isoDateToDmy(iso: string): string {
  const [y, m, d] = iso.split('-');
  if (!y || !m || !d) return iso;
  return `${d}/${m}/${y}`;
}

function shiftIsoDate(iso: string, deltaDays: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().slice(0, 10);
}

function getRdDayUtcBounds(isoDate: string): { startUtc: string; endUtc: string } {
  // República Dominicana es UTC-4 todo el año (sin DST)
  const startUtc = `${isoDate}T04:00:00.000Z`;
  const nextIso = shiftIsoDate(isoDate, 1);
  const endUtc = `${nextIso}T03:59:59.999Z`;
  return { startUtc, endUtc };
}

function parseCoordsString(raw?: string | null): { lat: number; lng: number } | null {
  if (!raw) return null;
  const match = String(raw).trim().match(/(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)/);
  if (!match) return null;
  const lat = parseFloat(match[1]);
  const lng = parseFloat(match[2]);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (lat < 17 || lat > 20.5 || lng < -72.5 || lng > -68) return null;
  return { lat, lng };
}

function parseRawNswoxTimeToMs(rawTime?: string | null): number | null {
  if (!rawTime) return null;
  // Formato "2026-12-04 08:34:06" en hora RD (UTC-4)
  const normalized = rawTime.replace(' ', 'T') + '-04:00';
  const ms = Date.parse(normalized);
  return Number.isFinite(ms) ? ms : null;
}

function haversineKmSimple(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function isCoordNearGpsTrack(
  coord: { lat: number; lng: number },
  puntos: GpsRecorridoPunto[],
  maxKm = 2.5
): boolean {
  if (puntos.length === 0) return false;
  // Chequear paso a paso (suficientemente rápido para <= 1200 puntos)
  for (let i = 0; i < puntos.length; i++) {
    const p = puntos[i];
    // Filtro rápido por grados (~0.03 deg ~ 3.3km)
    if (Math.abs(p.lat - coord.lat) > 0.04 || Math.abs(p.lng - coord.lng) > 0.04) continue;
    if (haversineKmSimple(coord.lat, coord.lng, p.lat, p.lng) <= maxKm) {
      return true;
    }
  }
  return false;
}

function findNearestGpsPointByTimestamp(
  isoTimestamp: string | null,
  puntos: GpsRecorridoPunto[]
): { lat: number; lng: number } | null {
  if (!isoTimestamp || puntos.length === 0) return null;
  const targetMs = Date.parse(isoTimestamp);
  if (!Number.isFinite(targetMs)) return null;

  let bestPt: GpsRecorridoPunto | null = null;
  let bestDiff = Infinity;

  for (const pt of puntos) {
    const ptMs = parseRawNswoxTimeToMs(pt.tiempo);
    if (ptMs === null) continue;
    const diff = Math.abs(ptMs - targetMs);
    if (diff < bestDiff) {
      bestDiff = diff;
      bestPt = pt;
    }
  }

  // Solo aceptar si el punto GPS más cercano está dentro de 25 minutos de la hora de entrega
  if (bestPt && bestDiff <= 25 * 60 * 1000) {
    return { lat: bestPt.lat, lng: bestPt.lng };
  }
  return null;
}

export const GpsRecorridoView: React.FC<GpsRecorridoViewProps> = ({
  initialDeviceId = null,
  onLockRequired,
}) => {
  const { logout } = useAuth();
  const navigate = useNavigate();

  const [camiones, setCamiones] = useState<GpsCamion[]>([]);
  const [loadingDevices, setLoadingDevices] = useState(true);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>(
    initialDeviceId ? String(initialDeviceId) : ''
  );
  const [selectedDate, setSelectedDate] = useState<string>(getTodayRdIsoDate);

  const [recorrido, setRecorrido] = useState<GpsRecorridoApiResponse | null>(null);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [authExpired, setAuthExpired] = useState(false);

  const [dayConduces, setDayConduces] = useState<DayConduceItem[]>([]);
  const [loadingConduces, setLoadingConduces] = useState(false);
  const [clienteCoordsMap, setClienteCoordsMap] = useState<Map<string, { lat: number; lng: number }>>(
    new Map()
  );

  const [panelTab, setPanelTab] = useState<'entregas' | 'pendientes' | 'paradas' | 'choferes'>('entregas');
  const [focusPoint, setFocusPoint] = useState<{ lat: number; lng: number; seq: number; label?: string } | null>(
    null
  );

  // Sincronizar si el usuario llega desde "Ver recorrido" en GPS en Vivo
  useEffect(() => {
    if (initialDeviceId) {
      setSelectedDeviceId(String(initialDeviceId));
    }
  }, [initialDeviceId]);

  // 1. Cargar lista de dispositivos GPS desde /api/flota
  const loadDevices = useCallback(async () => {
    setLoadingDevices(true);
    try {
      const res = await apiFetch('/api/flota', {
        method: 'GET',
        credentials: 'include',
        cache: 'no-store',
        headers: { Accept: 'application/json' },
      });

      if (res.status === 401) {
        setAuthExpired(true);
        setErrorMessage('Tu sesión expiró. Inicia sesión nuevamente para consultar el recorrido GPS.');
        return;
      }
      if (res.status === 403) {
        onLockRequired?.();
        return;
      }

      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setErrorMessage(data?.error || `Error cargando unidades GPS (HTTP ${res.status}).`);
        return;
      }

      const list: GpsCamion[] = Array.isArray(data)
        ? data
        : Array.isArray((data as FlotaApiResponse)?.camiones)
        ? (data as FlotaApiResponse).camiones
        : [];

      // Ordenar poniendo primero las unidades R-XX / C-XX (camiones de reparto)
      const sorted = [...list].sort((a, b) => {
        const aCode = extractTruckCodeFromDeviceName(a.nombre);
        const bCode = extractTruckCodeFromDeviceName(b.nombre);
        if (aCode && !bCode) return -1;
        if (!aCode && bCode) return 1;
        return a.nombre.localeCompare(b.nombre, 'es');
      });

      setCamiones(sorted);
      setSelectedDeviceId((prev) => {
        if (prev && sorted.some((c) => String(c.id) === prev)) return prev;
        // Preferir la primera unidad de ruta que tenga señal GPS activa
        const firstActiveRouteTruck = sorted.find(
          (c) => extractTruckCodeFromDeviceName(c.nombre) && c.estado !== 'offline'
        );
        const firstRouteTruck = sorted.find((c) => extractTruckCodeFromDeviceName(c.nombre));
        const picked = firstActiveRouteTruck || firstRouteTruck || sorted[0];
        return picked ? String(picked.id) : '';
      });
    } catch {
      setErrorMessage('No se pudo conectar con /api/flota.');
    } finally {
      setLoadingDevices(false);
    }
  }, [onLockRequired]);

  useEffect(() => {
    loadDevices();
  }, [loadDevices]);

  // 2. Cargar recorrido GPS del día para la unidad y fecha seleccionadas
  const loadHistory = useCallback(async () => {
    if (!selectedDeviceId || !selectedDate) return;
    setLoadingHistory(true);
    setErrorMessage(null);

    try {
      const params = new URLSearchParams({
        device_id: selectedDeviceId,
        date: selectedDate,
      });
      const res = await apiFetch(`/api/flota-recorrido?${params.toString()}`, {
        method: 'GET',
        credentials: 'include',
        cache: 'no-store',
        headers: { Accept: 'application/json' },
      });

      if (res.status === 401) {
        setAuthExpired(true);
        setErrorMessage('Tu sesión expiró. Inicia sesión nuevamente para consultar el recorrido.');
        return;
      }
      if (res.status === 403) {
        onLockRequired?.();
        return;
      }

      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setErrorMessage(data?.error || `Error consultando recorrido GPS (HTTP ${res.status}).`);
        setRecorrido(null);
        return;
      }

      setRecorrido(data as GpsRecorridoApiResponse);
      setAuthExpired(false);
    } catch {
      setErrorMessage('No se pudo obtener el recorrido GPS del día.');
    } finally {
      setLoadingHistory(false);
    }
  }, [selectedDeviceId, selectedDate, onLockRequired]);

  useEffect(() => {
    loadHistory();
  }, [loadHistory]);

  // 3. Cargar TODOS los conduces del día (entregados/devueltos en la fecha + en tránsito si es hoy)
  const loadDayConduces = useCallback(async () => {
    if (!selectedDate) return;
    setLoadingConduces(true);
    try {
      const todayIso = getTodayRdIsoDate();
      const isToday = selectedDate === todayIso;
      const dmy = isoDateToDmy(selectedDate);
      const { startUtc, endUtc } = getRdDayUtcBounds(selectedDate);

      const cols =
        'id, numero_conduce, numero_factura, numero_cliente, razon_social, ciudad, laboratorio, encomendado, estado, cantidad_bultos, cantidad_entregados, hora_entrega_exacta, fecha_entrega, nota, updated_at';

      const queries: Array<Promise<any>> = [
        // Entregados/Devueltos por fecha_entrega (DD/MM/YYYY o YYYY-MM-DD)
        supabase
          .from('conduces')
          .select(cols)
          .in('estado', ['Entregado', 'Devuelto'])
          .in('fecha_entrega', [dmy, selectedDate]),
        // Entregados por hora_entrega_exacta dentro del día RD
        supabase
          .from('conduces')
          .select(cols)
          .in('estado', ['Entregado', 'Devuelto'])
          .gte('hora_entrega_exacta', startUtc)
          .lte('hora_entrega_exacta', endUtc),
        // Devueltos actualizados ese día (en caso de no tener hora_entrega_exacta)
        supabase
          .from('conduces')
          .select(cols)
          .eq('estado', 'Devuelto')
          .gte('updated_at', startUtc)
          .lte('updated_at', endUtc),
      ];

      if (isToday) {
        queries.push(
          supabase
            .from('conduces')
            .select(cols)
            .eq('estado', 'En tránsito')
        );
      }

      const results = await Promise.all(queries);
      const merged = new Map<string, DayConduceItem>();

      for (const r of results) {
        if (r?.error || !Array.isArray(r?.data)) continue;
        for (const row of r.data) {
          if (!row?.id || merged.has(row.id)) continue;
          const encRaw = String(row.encomendado || '').trim();
          if (!encRaw || encRaw.toLowerCase() === 'almacen' || isTruckWarehouse(encRaw)) continue;

          merged.set(row.id, {
            id: row.id,
            numeroConduce: String(row.numero_conduce || ''),
            numeroFactura: String(row.numero_factura || ''),
            numeroCliente: String(row.numero_cliente || ''),
            razonSocial: String(row.razon_social || 'Cliente sin nombre'),
            ciudad: String(row.ciudad || ''),
            laboratorio: String(row.laboratorio || ''),
            encomendado: normalizeTruckCode(encRaw),
            estado: row.estado,
            cantidadBultos: Number(row.cantidad_bultos) || 1,
            cantidadEntregados:
              row.cantidad_entregados !== null && row.cantidad_entregados !== undefined
                ? Number(row.cantidad_entregados)
                : Number(row.cantidad_bultos) || 1,
            horaEntregaExacta: row.hora_entrega_exacta || null,
            fechaEntrega: row.fecha_entrega || null,
            nota: row.nota || null,
          });
        }
      }

      const items = Array.from(merged.values());
      setDayConduces(items);

      // Consultar coordenadas GPS de clientes involucrados
      const clientNums = Array.from(
        new Set(items.map((i) => i.numeroCliente.trim()).filter(Boolean))
      );

      if (clientNums.length > 0) {
        const coordsMap = new Map<string, { lat: number; lng: number }>();
        // Consultar en bloques de 200 por si hay muchos clientes
        for (let i = 0; i < clientNums.length; i += 200) {
          const chunk = clientNums.slice(i, i + 200);
          const { data: clData } = await supabase
            .from('clientes')
            .select('numero_cliente, ubicacion')
            .in('numero_cliente', chunk);

          if (clData) {
            for (const cl of clData) {
              const parsed = parseCoordsString(cl.ubicacion);
              if (parsed && cl.numero_cliente) {
                coordsMap.set(String(cl.numero_cliente).trim(), parsed);
              }
            }
          }
        }
        setClienteCoordsMap(coordsMap);
      } else {
        setClienteCoordsMap(new Map());
      }
    } catch (err) {
      console.error('Error cargando conduces del recorrido diario:', err);
    } finally {
      setLoadingConduces(false);
    }
  }, [selectedDate]);

  useEffect(() => {
    loadDayConduces();
  }, [loadDayConduces]);

  const selectedDevice = useMemo(
    () => camiones.find((c) => String(c.id) === selectedDeviceId) || null,
    [camiones, selectedDeviceId]
  );

  const selectedTruckCode = useMemo(
    () => extractTruckCodeFromDeviceName(selectedDevice?.nombre),
    [selectedDevice]
  );

  // Resumen por cada chofer/camión para el día seleccionado
  const summariesByTruck = useMemo(() => {
    const map = new Map<string, DriverDaySummary>();
    for (const item of dayConduces) {
      const code = item.encomendado;
      if (!code) continue;
      let s = map.get(code);
      if (!s) {
        s = {
          truckCode: code,
          conducesEntregados: 0,
          bultosEntregados: 0,
          conducesPendientes: 0,
          bultosPendientes: 0,
          conducesDevueltos: 0,
          bultosDevueltos: 0,
        };
        map.set(code, s);
      }
      if (item.estado === 'Entregado') {
        s.conducesEntregados += 1;
        s.bultosEntregados += item.cantidadEntregados;
      } else if (item.estado === 'Devuelto') {
        s.conducesDevueltos += 1;
        s.bultosDevueltos += item.cantidadBultos;
      } else if (item.estado === 'En tránsito') {
        s.conducesPendientes += 1;
        s.bultosPendientes += item.cantidadBultos;
      }
    }
    return map;
  }, [dayConduces]);

  // Conduces filtrados para la unidad seleccionada
  const selectedTruckConduces = useMemo(() => {
    if (!selectedTruckCode) return [];
    return dayConduces.filter((c) => c.encomendado === selectedTruckCode);
  }, [dayConduces, selectedTruckCode]);

  const deliveredList = useMemo(() => {
    return selectedTruckConduces
      .filter((c) => c.estado === 'Entregado' || c.estado === 'Devuelto')
      .sort((a, b) => {
        const ta = a.horaEntregaExacta ? Date.parse(a.horaEntregaExacta) : Number.MAX_SAFE_INTEGER;
        const tb = b.horaEntregaExacta ? Date.parse(b.horaEntregaExacta) : Number.MAX_SAFE_INTEGER;
        return ta - tb;
      });
  }, [selectedTruckConduces]);

  const pendingList = useMemo(() => {
    return selectedTruckConduces
      .filter((c) => c.estado === 'En tránsito')
      .sort((a, b) => a.razonSocial.localeCompare(b.razonSocial, 'es'));
  }, [selectedTruckConduces]);

  // Construir marcadores de entregas ANCLADOS al recorrido GPS real cuando existe señal GPS
  const deliveryMarkers = useMemo<RecorridoEntregaMarker[]>(() => {
    const puntos = recorrido?.puntos || [];
    const hasRealGps = puntos.length >= 2;
    let order = 0;

    // Si NO hay recorrido GPS real, detectar mediana geográfica para descartar coordenadas corruptas (ej. Santo Domingo en ruta del Cibao)
    let medianLat: number | null = null;
    let medianLng: number | null = null;
    if (!hasRealGps) {
      const allCoords = [...deliveredList, ...pendingList]
        .map((it) => clienteCoordsMap.get(it.numeroCliente.trim()))
        .filter((c): c is { lat: number; lng: number } => Boolean(c));
      if (allCoords.length >= 4) {
        const lats = allCoords.map((c) => c.lat).sort((a, b) => a - b);
        const lngs = allCoords.map((c) => c.lng).sort((a, b) => a - b);
        const mid = Math.floor(allCoords.length / 2);
        medianLat = lats[mid];
        medianLng = lngs[mid];
      }
    }

    const mappedDelivered: RecorridoEntregaMarker[] = deliveredList.map((item) => {
      if (item.estado === 'Entregado') order += 1;
      const clientCoord = clienteCoordsMap.get(item.numeroCliente.trim()) || null;
      const gpsCoord = hasRealGps
        ? findNearestGpsPointByTimestamp(item.horaEntregaExacta, puntos)
        : null;

      let chosenCoord: { lat: number; lng: number } | null = null;
      let coordSource: 'cliente' | 'gps_hora' | 'none' = 'none';

      if (hasRealGps) {
        // Priorizar coordenada del cliente SOLO si coincide con la ruta GPS real (<= 2.5 km)
        if (clientCoord && isCoordNearGpsTrack(clientCoord, puntos, 2.5)) {
          chosenCoord = clientCoord;
          coordSource = 'cliente';
        } else if (gpsCoord) {
          // Si el cliente no tiene GPS o su coordenada está mal guardada lejos de la ruta, usar la posición GPS real a la hora de entrega
          chosenCoord = gpsCoord;
          coordSource = 'gps_hora';
        }
      } else if (clientCoord) {
        const isOutlier =
          medianLat !== null &&
          medianLng !== null &&
          haversineKmSimple(clientCoord.lat, clientCoord.lng, medianLat, medianLng) > 75;
        if (!isOutlier) {
          chosenCoord = clientCoord;
          coordSource = 'cliente';
        }
      }

      return {
        id: item.id,
        orderNumber: order,
        numeroConduce: item.numeroConduce,
        razonSocial: item.razonSocial,
        ciudad: item.ciudad,
        laboratorio: item.laboratorio,
        bultos: item.estado === 'Entregado' ? item.cantidadEntregados : item.cantidadBultos,
        estado: item.estado,
        horaEntrega: item.horaEntregaExacta,
        horaLabel: item.horaEntregaExacta ? formatEsDoTime(item.horaEntregaExacta) : undefined,
        nota: item.nota || undefined,
        lat: chosenCoord?.lat ?? null,
        lng: chosenCoord?.lng ?? null,
        coordSource,
      };
    });

    const mappedPending: RecorridoEntregaMarker[] = pendingList.map((item) => {
      const clientCoord = clienteCoordsMap.get(item.numeroCliente.trim()) || null;
      let validCoord: { lat: number; lng: number } | null = null;
      if (clientCoord) {
        if (hasRealGps) {
          // Mostrar pendientes cercanos a la zona del recorrido (<= 35 km) para evitar pines corruptos lejanos
          if (isCoordNearGpsTrack(clientCoord, puntos, 35)) {
            validCoord = clientCoord;
          }
        } else {
          const isOutlier =
            medianLat !== null &&
            medianLng !== null &&
            haversineKmSimple(clientCoord.lat, clientCoord.lng, medianLat, medianLng) > 75;
          if (!isOutlier) validCoord = clientCoord;
        }
      }
      return {
        id: item.id,
        orderNumber: 0,
        numeroConduce: item.numeroConduce,
        razonSocial: item.razonSocial,
        ciudad: item.ciudad,
        laboratorio: item.laboratorio,
        bultos: item.cantidadBultos,
        estado: 'En tránsito',
        lat: validCoord?.lat ?? null,
        lng: validCoord?.lng ?? null,
        coordSource: validCoord ? 'cliente' : 'none',
      };
    });

    return [...mappedDelivered, ...mappedPending];
  }, [deliveredList, pendingList, clienteCoordsMap, recorrido?.puntos]);

  const currentSummary = useMemo<DriverDaySummary>(() => {
    if (selectedTruckCode && summariesByTruck.has(selectedTruckCode)) {
      return summariesByTruck.get(selectedTruckCode)!;
    }
    return {
      truckCode: selectedTruckCode || '',
      conducesEntregados: 0,
      bultosEntregados: 0,
      conducesPendientes: 0,
      bultosPendientes: 0,
      conducesDevueltos: 0,
      bultosDevueltos: 0,
    };
  }, [selectedTruckCode, summariesByTruck]);

  const totalConducesDriver =
    currentSummary.conducesEntregados +
    currentSummary.conducesPendientes +
    currentSummary.conducesDevueltos;
  const totalBultosDriver =
    currentSummary.bultosEntregados +
    currentSummary.bultosPendientes +
    currentSummary.bultosDevueltos;
  const completionPct =
    totalConducesDriver > 0
      ? Math.round((currentSummary.conducesEntregados / totalConducesDriver) * 100)
      : 0;

  // Paradas significativas (>= 2 min)
  const significantStops = useMemo(() => {
    return (recorrido?.paradas || []).filter((p) => p.duracionSegundos >= 120 || !p.duracionSegundos);
  }, [recorrido?.paradas]);

  // Lista global de choferes con actividad del día
  const allDriversSummaryList = useMemo(() => {
    return camiones
      .map((dev) => {
        const code = extractTruckCodeFromDeviceName(dev.nombre);
        const summary = code ? summariesByTruck.get(code) : undefined;
        return {
          device: dev,
          truckCode: code,
          summary: summary || {
            truckCode: code || '',
            conducesEntregados: 0,
            bultosEntregados: 0,
            conducesPendientes: 0,
            bultosPendientes: 0,
            conducesDevueltos: 0,
            bultosDevueltos: 0,
          },
        };
      })
      .filter((row) => row.truckCode || row.summary.conducesEntregados > 0)
      .sort((a, b) => {
        const totalA = a.summary.conducesEntregados + a.summary.conducesPendientes;
        const totalB = b.summary.conducesEntregados + b.summary.conducesPendientes;
        if (totalB !== totalA) return totalB - totalA;
        return a.device.nombre.localeCompare(b.device.nombre, 'es');
      });
  }, [camiones, summariesByTruck]);

  const handleRefreshAll = () => {
    loadHistory();
    loadDayConduces();
  };

  const handleReLogin = () => {
    logout();
    navigate('/login', { replace: true, state: { from: { pathname: '/monitoreo' } } });
  };

  const todayIso = getTodayRdIsoDate();
  const yesterdayIso = shiftIsoDate(todayIso, -1);
  const displayDistance = recorrido?.resumen.distancia || '0 Km';

  return (
    <div className="flex flex-col gap-2 lg:flex-1 lg:min-h-0">
      {/* Barra superior compacta: Selector de chofer + Fecha + KPIs de recorrido */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-xl px-3 py-2 flex flex-wrap items-center justify-between gap-2 shadow-2xs shrink-0">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-royal-blue text-royal-yellow flex items-center justify-center shadow-xs shrink-0">
            <Route className="h-4 w-4" />
          </div>

          {/* Selector de Camión / Chofer */}
          <div className="flex items-center gap-1.5">
            <Truck className="h-3.5 w-3.5 text-slate-400 shrink-0 hidden sm:block" />
            <select
              value={selectedDeviceId}
              onChange={(e) => setSelectedDeviceId(e.target.value)}
              disabled={loadingDevices || camiones.length === 0}
              className="h-8 px-2.5 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-royal-blue cursor-pointer max-w-[260px]"
            >
              {camiones.length === 0 ? (
                <option value="">{loadingDevices ? 'Cargando unidades...' : 'Sin unidades GPS'}</option>
              ) : (
                camiones.map((c) => {
                  const code = extractTruckCodeFromDeviceName(c.nombre);
                  const sum = code ? summariesByTruck.get(code) : null;
                  const extra = sum
                    ? ` · ${sum.conducesEntregados}/${sum.conducesEntregados + sum.conducesPendientes + sum.conducesDevueltos} ent.`
                    : '';
                  const signalTag = c.estado === 'offline' ? ' [Sin GPS]' : '';
                  return (
                    <option key={String(c.id)} value={String(c.id)}>
                      {c.nombre}
                      {extra}
                      {signalTag}
                    </option>
                  );
                })
              )}
            </select>
          </div>

          {/* Selector de Fecha + Atajos Hoy / Ayer */}
          <div className="flex items-center gap-1">
            <div className="relative flex items-center">
              <Calendar className="h-3.5 w-3.5 text-slate-400 absolute left-2 pointer-events-none" />
              <input
                type="date"
                value={selectedDate}
                max={todayIso}
                onChange={(e) => setSelectedDate(e.target.value || todayIso)}
                className="h-8 pl-7 pr-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-royal-blue"
              />
            </div>
            <Button
              type="button"
              size="sm"
              variant={selectedDate === todayIso ? 'default' : 'outline'}
              onClick={() => setSelectedDate(todayIso)}
              className={`h-8 px-2 text-[11px] ${
                selectedDate === todayIso ? 'bg-royal-blue text-white hover:bg-royal-blue/90' : ''
              }`}
            >
              Hoy
            </Button>
            <Button
              type="button"
              size="sm"
              variant={selectedDate === yesterdayIso ? 'default' : 'outline'}
              onClick={() => setSelectedDate(yesterdayIso)}
              className={`h-8 px-2 text-[11px] ${
                selectedDate === yesterdayIso ? 'bg-royal-blue text-white hover:bg-royal-blue/90' : ''
              }`}
            >
              Ayer
            </Button>
          </div>
        </div>

        {/* Métricas rápidas del recorrido + Actualizar */}
        <div className="flex flex-wrap items-center gap-2 ml-auto">
          <div className="hidden xl:flex items-center gap-3 bg-slate-50/90 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-700 rounded-full px-3 py-1 text-xs">
            <span className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-300">
              <Navigation className="h-3 w-3 text-royal-blue" />
              <strong className="text-slate-900 dark:text-white">
                {displayDistance}
              </strong>
            </span>
            <span className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-300">
              <Clock className="h-3 w-3 text-emerald-600" />
              <strong className="text-slate-900 dark:text-white">
                {recorrido?.resumen.tiempoMovimiento || '0s'}
              </strong>
            </span>
            <span className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-300">
              <Gauge className="h-3 w-3 text-amber-600" />
              <strong className="text-slate-900 dark:text-white">
                {recorrido?.resumen.velocidadMaxima || '0 kph'}
              </strong>
            </span>
            <span className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-300">
              <PackageCheck className="h-3 w-3 text-emerald-600" />
              <strong className="text-emerald-700 dark:text-emerald-400">
                {currentSummary.conducesEntregados}/{totalConducesDriver} cond · {currentSummary.bultosEntregados} bultos
              </strong>
            </span>
          </div>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleRefreshAll}
            disabled={loadingHistory || loadingConduces}
            className="h-7 px-2.5 text-xs font-medium bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 mr-1.5 ${loadingHistory || loadingConduces ? 'animate-spin' : ''}`}
            />
            Actualizar
          </Button>
        </div>
      </div>

      {/* Aviso de error si ocurre */}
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
            <Button type="button" variant="outline" size="sm" onClick={handleRefreshAll} className="h-7 px-2.5 text-xs">
              Reintentar
            </Button>
          )}
        </div>
      )}

      {/* Grid principal sin scroll de página en escritorio */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-2.5 items-start lg:items-stretch lg:flex-1 lg:min-h-0">
        {/* Mapa de recorrido (izquierda en desktop) */}
        <div className="order-2 lg:order-1 lg:col-span-8 xl:col-span-8 w-full lg:h-full lg:min-h-0">
          <GpsRecorridoMapa
            truckLabel={selectedDevice?.nombre || 'Unidad GPS'}
            puntos={recorrido?.puntos || []}
            inicio={recorrido?.inicio || null}
            fin={recorrido?.fin || null}
            paradas={recorrido?.paradas || []}
            entregas={deliveryMarkers}
            isLoading={loadingHistory}
            focusPoint={focusPoint}
          />
        </div>

        {/* Panel derecho: Entregas, Bultos, Paradas y Resumen por Chofer */}
        <div className="order-1 lg:order-2 lg:col-span-4 xl:col-span-4 w-full lg:h-full lg:min-h-0">
          <Card className="border border-slate-200/90 dark:border-slate-800 shadow-sm flex flex-col bg-white dark:bg-slate-900 rounded-xl overflow-hidden lg:h-full lg:min-h-0">
            <CardHeader className="p-2.5 pb-2 border-b border-slate-100 dark:border-slate-800 space-y-2 shrink-0">
              {/* Info unidad + avance */}
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <h2 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                    {selectedDevice?.nombre || 'Selecciona unidad'}
                  </h2>
                  <p className="text-[11px] text-slate-500 flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                    <span>{displayDistance}</span>
                    <span>·</span>
                    <span>
                      {recorrido && recorrido.puntos.length >= 2
                        ? `Mov: ${recorrido.resumen.tiempoMovimiento}`
                        : 'Sin señal GPS este día'}
                    </span>
                    {selectedTruckCode && (
                      <>
                        <span>·</span>
                        <span className="font-semibold text-royal-blue dark:text-royal-yellow">
                          Ruta {selectedTruckCode}
                        </span>
                      </>
                    )}
                  </p>
                </div>
                <Badge className="bg-emerald-600 text-white font-bold text-[11px] shrink-0">
                  {completionPct}%
                </Badge>
              </div>

              {/* Barra de progreso */}
              <Progress value={completionPct} className="h-1.5" />

              {/* Inicio y Fin del recorrido GPS real (clicables para ir directo en el mapa) */}
              {recorrido && recorrido.puntos.length >= 2 && (recorrido.inicio || recorrido.fin) && (() => {
                const startPt = recorrido.inicio || recorrido.puntos[0];
                const endPt = recorrido.fin || recorrido.puntos[recorrido.puntos.length - 1];
                const startLat = startPt?.lat ?? null;
                const startLng = startPt?.lng ?? null;
                const endLat = endPt?.lat ?? null;
                const endLng = endPt?.lng ?? null;
                const startTimeText = formatRawRdTime(startPt?.tiempo);
                const endTimeText = formatRawRdTime(endPt?.tiempo);

                return (
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      disabled={startLat === null || startLng === null}
                      onClick={() => {
                        if (startLat !== null && startLng !== null) {
                          setFocusPoint({ lat: startLat, lng: startLng, seq: Date.now(), label: 'Inicio' });
                        }
                      }}
                      className="flex items-center justify-between gap-1.5 px-2 py-1 rounded-lg border border-emerald-200 dark:border-emerald-800/60 bg-emerald-50/70 dark:bg-emerald-950/30 hover:bg-emerald-100/70 transition-colors text-left cursor-pointer disabled:opacity-60"
                    >
                      <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                        <span className="w-2 h-2 rounded-full bg-emerald-600 shrink-0" />
                        INICIO
                      </span>
                      <span className="text-[10px] font-semibold text-emerald-900 dark:text-emerald-200 truncate">
                        {startTimeText}
                      </span>
                    </button>

                    <button
                      type="button"
                      disabled={endLat === null || endLng === null}
                      onClick={() => {
                        if (endLat !== null && endLng !== null) {
                          setFocusPoint({ lat: endLat, lng: endLng, seq: Date.now(), label: 'Fin' });
                        }
                      }}
                      className="flex items-center justify-between gap-1.5 px-2 py-1 rounded-lg border border-royal-blue/30 dark:border-blue-800/60 bg-blue-50/70 dark:bg-blue-950/30 hover:bg-blue-100/70 transition-colors text-left cursor-pointer disabled:opacity-60"
                    >
                      <span className="inline-flex items-center gap-1 text-[10px] font-bold text-royal-blue dark:text-royal-yellow">
                        <span className="w-2 h-2 rounded-full bg-royal-yellow border border-royal-blue shrink-0" />
                        FIN
                      </span>
                      <span className="text-[10px] font-semibold text-slate-800 dark:text-slate-200 truncate">
                        {endTimeText}
                      </span>
                    </button>
                  </div>
                );
              })()}

              {/* 3 tarjetas resumen de conduces y bultos */}
              <div className="grid grid-cols-3 gap-1.5 text-center">
                <div className="rounded-lg bg-emerald-50/80 dark:bg-emerald-950/30 border border-emerald-200/70 dark:border-emerald-800/50 px-1.5 py-1.5">
                  <p className="text-[10px] font-semibold text-emerald-700 dark:text-emerald-400 uppercase">
                    Entregados
                  </p>
                  <p className="text-sm font-extrabold text-emerald-700 dark:text-emerald-300 leading-tight">
                    {currentSummary.conducesEntregados}
                  </p>
                  <p className="text-[10px] text-emerald-700/80 dark:text-emerald-400/80 font-medium">
                    {currentSummary.bultosEntregados} bultos
                  </p>
                </div>

                <div className="rounded-lg bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200/70 dark:border-amber-800/50 px-1.5 py-1.5">
                  <p className="text-[10px] font-semibold text-amber-700 dark:text-amber-400 uppercase">
                    Pendientes
                  </p>
                  <p className="text-sm font-extrabold text-amber-700 dark:text-amber-300 leading-tight">
                    {currentSummary.conducesPendientes}
                  </p>
                  <p className="text-[10px] text-amber-700/80 dark:text-amber-400/80 font-medium">
                    {currentSummary.bultosPendientes} bultos
                  </p>
                </div>

                <div className="rounded-lg bg-rose-50/80 dark:bg-rose-950/30 border border-rose-200/70 dark:border-rose-800/50 px-1.5 py-1.5">
                  <p className="text-[10px] font-semibold text-rose-700 dark:text-rose-400 uppercase">
                    Devueltos
                  </p>
                  <p className="text-sm font-extrabold text-rose-700 dark:text-rose-300 leading-tight">
                    {currentSummary.conducesDevueltos}
                  </p>
                  <p className="text-[10px] text-rose-700/80 dark:text-rose-400/80 font-medium">
                    {currentSummary.bultosDevueltos} bultos
                  </p>
                </div>
              </div>

              {/* Sub-pestañas del panel */}
              <div className="grid grid-cols-4 gap-0.5 bg-slate-100 dark:bg-slate-800 p-0.5 rounded-lg text-[10px]">
                <button
                  type="button"
                  onClick={() => setPanelTab('entregas')}
                  className={`py-1 px-1 rounded-md font-semibold transition-colors truncate ${
                    panelTab === 'entregas'
                      ? 'bg-white dark:bg-slate-900 text-royal-blue dark:text-white shadow-2xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                  }`}
                >
                  Ent. ({deliveredList.length})
                </button>
                <button
                  type="button"
                  onClick={() => setPanelTab('pendientes')}
                  className={`py-1 px-1 rounded-md font-semibold transition-colors truncate ${
                    panelTab === 'pendientes'
                      ? 'bg-white dark:bg-slate-900 text-royal-blue dark:text-white shadow-2xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                  }`}
                >
                  Pend. ({pendingList.length})
                </button>
                <button
                  type="button"
                  onClick={() => setPanelTab('paradas')}
                  className={`py-1 px-1 rounded-md font-semibold transition-colors truncate ${
                    panelTab === 'paradas'
                      ? 'bg-white dark:bg-slate-900 text-royal-blue dark:text-white shadow-2xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                  }`}
                >
                  Paradas ({significantStops.length})
                </button>
                <button
                  type="button"
                  onClick={() => setPanelTab('choferes')}
                  className={`py-1 px-1 rounded-md font-semibold transition-colors truncate ${
                    panelTab === 'choferes'
                      ? 'bg-white dark:bg-slate-900 text-royal-blue dark:text-white shadow-2xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                  }`}
                >
                  Choferes
                </button>
              </div>
            </CardHeader>

            <CardContent className="p-2 flex-1 min-h-0 flex flex-col">
              <ScrollArea className="h-[320px] sm:h-[360px] lg:h-full lg:min-h-0 lg:flex-1 pr-2">
                {loadingConduces && panelTab !== 'paradas' ? (
                  <div className="py-10 flex items-center justify-center gap-2 text-xs text-slate-500">
                    <Loader2 className="h-4 w-4 animate-spin text-royal-blue" />
                    Cargando conduces del día...
                  </div>
                ) : panelTab === 'entregas' ? (
                  deliveredList.length === 0 ? (
                    <div className="py-10 text-center text-xs text-slate-400 space-y-1">
                      <PackageCheck className="h-7 w-7 mx-auto opacity-40" />
                      <p className="font-medium text-slate-500">
                        Sin entregas registradas el {isoDateToDmy(selectedDate)}
                      </p>
                      {!selectedTruckCode && (
                        <p className="text-[11px]">
                          Esta unidad GPS no tiene código de ruta (ej. R-01..R-09) asociado a conduces.
                        </p>
                      )}
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      {deliveryMarkers
                        .filter((m) => m.estado === 'Entregado' || m.estado === 'Devuelto')
                        .map((item) => {
                          const hasCoords = item.lat !== null && item.lng !== null;
                          const isReturned = item.estado === 'Devuelto';
                          return (
                            <div
                              key={item.id}
                              role={hasCoords ? 'button' : undefined}
                              tabIndex={hasCoords ? 0 : undefined}
                              onClick={() => {
                                if (hasCoords && item.lat !== null && item.lng !== null) {
                                  setFocusPoint({
                                    lat: item.lat,
                                    lng: item.lng,
                                    seq: Date.now(),
                                    label: item.razonSocial,
                                  });
                                }
                              }}
                              className={`p-2 rounded-xl border text-xs transition-colors ${
                                isReturned
                                  ? 'border-rose-200 bg-rose-50/40 dark:bg-rose-950/20 dark:border-rose-900/50'
                                  : 'border-slate-100 dark:border-slate-800 bg-white dark:bg-slate-800/40'
                              } ${hasCoords ? 'cursor-pointer hover:border-royal-blue/50 hover:bg-blue-50/30' : ''}`}
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div className="flex items-start gap-2 min-w-0">
                                  <span
                                    className={`w-5 h-5 rounded-full text-[10px] font-bold text-white flex items-center justify-center shrink-0 mt-0.5 ${
                                      isReturned ? 'bg-rose-600' : 'bg-emerald-600'
                                    }`}
                                  >
                                    {isReturned ? '!' : item.orderNumber}
                                  </span>
                                  <div className="min-w-0">
                                    <p className="font-bold text-slate-900 dark:text-slate-100 leading-tight truncate">
                                      {item.razonSocial}
                                    </p>
                                    <p className="text-[10px] text-slate-500 truncate mt-0.5">
                                      Cond: <strong className="text-slate-700 dark:text-slate-300">{item.numeroConduce}</strong>
                                      {item.ciudad ? ` · ${item.ciudad}` : ''}
                                      {item.laboratorio ? ` · ${item.laboratorio}` : ''}
                                    </p>
                                  </div>
                                </div>

                                <div className="flex flex-col items-end shrink-0 gap-0.5">
                                  <Badge
                                    variant="outline"
                                    className={`text-[10px] px-1.5 py-0 font-bold ${
                                      isReturned
                                        ? 'border-rose-300 text-rose-700 bg-rose-50'
                                        : 'border-emerald-300 text-emerald-700 bg-emerald-50'
                                    }`}
                                  >
                                    <Package className="h-2.5 w-2.5 mr-0.5" />
                                    {item.bultos}
                                  </Badge>
                                  <span className="text-[10px] text-slate-400 inline-flex items-center gap-0.5">
                                    <Clock className="h-2.5 w-2.5" />
                                    {item.horaLabel || '—'}
                                  </span>
                                </div>
                              </div>

                              {item.nota && (
                                <p className="mt-1 text-[10px] text-rose-600 truncate">
                                  Nota: {item.nota}
                                </p>
                              )}

                              <div className="mt-1 flex items-center justify-between text-[10px] text-slate-400">
                                <span className="inline-flex items-center gap-1">
                                  {isReturned ? (
                                    <XCircle className="h-3 w-3 text-rose-500" />
                                  ) : (
                                    <CheckCircle2 className="h-3 w-3 text-emerald-500" />
                                  )}
                                  {item.estado}
                                </span>
                                {hasCoords ? (
                                  <span className="text-royal-blue dark:text-royal-yellow font-medium inline-flex items-center gap-0.5">
                                    <MapPin className="h-2.5 w-2.5" />
                                    Ver en mapa
                                  </span>
                                ) : (
                                  <span>Sin GPS</span>
                                )}
                              </div>
                            </div>
                          );
                        })}
                    </div>
                  )
                ) : panelTab === 'pendientes' ? (
                  pendingList.length === 0 ? (
                    <div className="py-10 text-center text-xs text-slate-400 space-y-1">
                      <CheckCircle2 className="h-7 w-7 mx-auto text-emerald-500/50" />
                      <p className="font-medium text-slate-500">
                        {selectedDate === todayIso
                          ? 'Sin conduces pendientes en este camión'
                          : 'Los pendientes solo se muestran para la fecha de hoy'}
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      {deliveryMarkers
                        .filter((m) => m.estado === 'En tránsito')
                        .map((item) => {
                          const hasCoords = item.lat !== null && item.lng !== null;
                          return (
                            <div
                              key={item.id}
                              onClick={() => {
                                if (hasCoords && item.lat !== null && item.lng !== null) {
                                  setFocusPoint({ lat: item.lat, lng: item.lng, seq: Date.now() });
                                }
                              }}
                              className={`p-2 rounded-xl border border-amber-200/70 bg-amber-50/30 dark:bg-amber-950/15 dark:border-amber-900/40 text-xs ${
                                hasCoords ? 'cursor-pointer hover:border-amber-400' : ''
                              }`}
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0">
                                  <p className="font-bold text-slate-900 dark:text-slate-100 truncate">
                                    {item.razonSocial}
                                  </p>
                                  <p className="text-[10px] text-slate-500 truncate mt-0.5">
                                    Cond: <strong>{item.numeroConduce}</strong>
                                    {item.ciudad ? ` · ${item.ciudad}` : ''}
                                    {item.laboratorio ? ` · ${item.laboratorio}` : ''}
                                  </p>
                                </div>
                                <Badge
                                  variant="outline"
                                  className="text-[10px] px-1.5 py-0 font-bold border-amber-300 text-amber-700 bg-amber-50 shrink-0"
                                >
                                  <Package className="h-2.5 w-2.5 mr-0.5" />
                                  {item.bultos}
                                </Badge>
                              </div>
                            </div>
                          );
                        })}
                    </div>
                  )
                ) : panelTab === 'paradas' ? (
                  significantStops.length === 0 ? (
                    <div className="py-10 text-center text-xs text-slate-400 space-y-1">
                      <MapPin className="h-7 w-7 mx-auto opacity-40" />
                      <p className="font-medium text-slate-500">
                        Sin paradas GPS (&ge; 2 min) registradas este día
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      {significantStops.map((stop, idx) => (
                        <div
                          key={`${stop.inicio || idx}-${idx}`}
                          onClick={() =>
                            setFocusPoint({ lat: stop.lat, lng: stop.lng, seq: Date.now() })
                          }
                          className="p-2 rounded-xl border border-slate-100 dark:border-slate-800 bg-white dark:bg-slate-800/40 hover:border-amber-400 hover:bg-amber-50/30 cursor-pointer transition-colors text-xs"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="w-5 h-5 rounded-full bg-amber-500 text-white text-[10px] font-bold flex items-center justify-center shrink-0">
                                {idx + 1}
                              </span>
                              <div className="min-w-0">
                                <p className="font-bold text-slate-900 dark:text-slate-100">
                                  {formatRawRdTime(stop.inicio)}
                                  {stop.fin ? ` → ${formatRawRdTime(stop.fin)}` : ''}
                                </p>
                                <p className="text-[10px] text-slate-500">
                                  Duración: <strong className="text-amber-700 dark:text-amber-400">{stop.duracion || '—'}</strong>
                                </p>
                              </div>
                            </div>
                            <span className="text-[10px] font-semibold text-royal-blue dark:text-royal-yellow shrink-0 inline-flex items-center gap-0.5">
                              <MapPin className="h-3 w-3" /> Ir
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  )
                ) : (
                  /* Resumen de todos los choferes del día */
                  <div className="space-y-1.5">
                    {allDriversSummaryList.map(({ device, truckCode, summary }) => {
                      const isCurrent = String(device.id) === selectedDeviceId;
                      const totCond =
                        summary.conducesEntregados +
                        summary.conducesPendientes +
                        summary.conducesDevueltos;
                      const totBultos =
                        summary.bultosEntregados +
                        summary.bultosPendientes +
                        summary.bultosDevueltos;
                      const pct =
                        totCond > 0 ? Math.round((summary.conducesEntregados / totCond) * 100) : 0;

                      return (
                        <div
                          key={String(device.id)}
                          onClick={() => {
                            setSelectedDeviceId(String(device.id));
                            setPanelTab('entregas');
                          }}
                          className={`p-2 rounded-xl border text-xs cursor-pointer transition-colors ${
                            isCurrent
                              ? 'border-royal-blue bg-blue-50/50 dark:bg-blue-950/30 ring-1 ring-royal-blue/25'
                              : 'border-slate-100 dark:border-slate-800 bg-white dark:bg-slate-800/40 hover:border-slate-300'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-bold text-slate-900 dark:text-slate-100 truncate">
                              {device.nombre}
                            </span>
                            <Badge
                              variant="outline"
                              className="text-[10px] font-bold border-emerald-300 text-emerald-700 bg-emerald-50 shrink-0"
                            >
                              {summary.conducesEntregados}/{totCond} cond
                            </Badge>
                          </div>
                          <div className="mt-1 flex items-center justify-between text-[10px] text-slate-500">
                            <span>
                              Bultos entregados:{' '}
                              <strong className="text-emerald-700 dark:text-emerald-400">
                                {summary.bultosEntregados}
                              </strong>
                              /{totBultos}
                            </span>
                            {truckCode && <span className="font-semibold">{pct}%</span>}
                          </div>
                          {totCond > 0 && <Progress value={pct} className="h-1 mt-1" />}
                        </div>
                      );
                    })}
                  </div>
                )}
              </ScrollArea>

              {/* Pie compacto con total de la unidad */}
              {totalConducesDriver > 0 && (
                <div className="mt-1.5 pt-1.5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-[11px] text-slate-500 shrink-0">
                  <span>
                    Total día: <strong className="text-slate-800 dark:text-slate-200">{totalConducesDriver} conduces</strong>
                  </span>
                  <span>
                    <strong className="text-emerald-700 dark:text-emerald-400">{currentSummary.bultosEntregados}</strong> /{' '}
                    <strong className="text-slate-800 dark:text-slate-200">{totalBultosDriver} bultos</strong>
                  </span>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
};
