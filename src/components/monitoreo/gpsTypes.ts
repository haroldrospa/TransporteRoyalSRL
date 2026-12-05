export type GpsEstado = 'online' | 'engine' | 'ack' | 'offline';

export interface GpsCamion {
  id: number | string;
  nombre: string;
  estado: GpsEstado;
  lat: number | null;
  lng: number | null;
  velocidad: number;
  rumbo: number;
  direccion: string | null;
  chofer: string | null;
  detenido: string | null;
  motor: boolean | null;
  bateria?: number | null;
  corriente?: boolean | null;
  satelites?: number | null;
  odometroKm?: number | null;
  altitud?: number | null;
  placa?: string | null;
  protocolo?: string | null;
  actualizado: string | null;
}

export interface VehicleCamerasConfig {
  delantera?: string;
  interior?: string;
  trasera?: string;
}

export type FleetCamerasMap = Record<string, VehicleCamerasConfig>;

export interface FlotaApiResponse {
  camiones: GpsCamion[];
  total: number;
  actualizado: string;
}

export interface GpsStatusMeta {
  key: GpsEstado;
  label: string;
  shortLabel: string;
  color: string;
  bgSoft: string;
  textColor: string;
  borderColor: string;
}

export const GPS_STATUS_ORDER: GpsEstado[] = ['online', 'engine', 'ack', 'offline'];

export const GPS_STATUS_META: Record<GpsEstado, GpsStatusMeta> = {
  online: {
    key: 'online',
    label: 'En movimiento',
    shortLabel: 'Movimiento',
    color: '#16a34a',
    bgSoft: 'bg-green-50 dark:bg-green-950/40',
    textColor: 'text-green-700 dark:text-green-400',
    borderColor: 'border-green-200 dark:border-green-800',
  },
  engine: {
    key: 'engine',
    label: 'Motor encendido',
    shortLabel: 'Motor enc.',
    color: '#2563eb',
    bgSoft: 'bg-blue-50 dark:bg-blue-950/40',
    textColor: 'text-blue-700 dark:text-blue-400',
    borderColor: 'border-blue-200 dark:border-blue-800',
  },
  ack: {
    key: 'ack',
    label: 'Detenido',
    shortLabel: 'Detenido',
    color: '#f59e0b',
    bgSoft: 'bg-amber-50 dark:bg-amber-950/40',
    textColor: 'text-amber-700 dark:text-amber-400',
    borderColor: 'border-amber-200 dark:border-amber-800',
  },
  offline: {
    key: 'offline',
    label: 'Sin señal',
    shortLabel: 'Sin señal',
    color: '#9ca3af',
    bgSoft: 'bg-slate-100 dark:bg-slate-800/70',
    textColor: 'text-slate-600 dark:text-slate-400',
    borderColor: 'border-slate-200 dark:border-slate-700',
  },
};

export const RD_CENTER: [number, number] = [18.9, -70.2];
export const RD_DEFAULT_ZOOM = 8;

const esDoDateTimeFormatter = new Intl.DateTimeFormat('es-DO', {
  dateStyle: 'short',
  timeStyle: 'medium',
});

const esDoTimeFormatter = new Intl.DateTimeFormat('es-DO', {
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: true,
});

export function formatEsDoDateTime(iso?: string | null): string {
  if (!iso) return 'Sin registro';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Sin registro';
  return esDoDateTimeFormatter.format(d);
}

export function formatEsDoTime(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return esDoTimeFormatter.format(d);
}

export function hasValidCoords(camion: GpsCamion): camion is GpsCamion & { lat: number; lng: number } {
  return (
    typeof camion.lat === 'number' &&
    typeof camion.lng === 'number' &&
    Number.isFinite(camion.lat) &&
    Number.isFinite(camion.lng) &&
    !(camion.lat === 0 && camion.lng === 0)
  );
}

export function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export interface GpsRecorridoPunto {
  lat: number;
  lng: number;
  velocidad: number;
  rumbo: number;
  tiempo: string | null;
  horaMostrar: string | null;
}

export interface GpsRecorridoParada {
  lat: number;
  lng: number;
  inicio: string | null;
  fin: string | null;
  horaMostrar: string | null;
  duracion: string | null;
  duracionSegundos: number;
}

export interface GpsRecorridoApiResponse {
  deviceId: number | string;
  fecha: string;
  resumen: {
    distancia: string;
    velocidadMaxima: string;
    tiempoMovimiento: string;
    tiempoDetenido: string;
    totalPuntosOriginales: number;
    totalPuntos: number;
    totalParadas: number;
  };
  inicio: GpsRecorridoPunto | null;
  fin: GpsRecorridoPunto | null;
  puntos: GpsRecorridoPunto[];
  paradas: GpsRecorridoParada[];
  actualizado: string;
}

export interface RecorridoEntregaMarker {
  id: string;
  orderNumber: number;
  numeroConduce: string;
  razonSocial: string;
  ciudad: string;
  laboratorio: string;
  bultos: number;
  estado: 'Entregado' | 'En tránsito' | 'Devuelto';
  horaEntrega?: string | null;
  horaLabel?: string;
  nota?: string;
  lat: number | null;
  lng: number | null;
  coordSource: 'cliente' | 'gps_hora' | 'none';
}

/**
 * Extrae el código de ruta canónico (ej. "R-03 Riqui h100" -> "R-03", "C-01..." -> "C-01")
 */
export function extractTruckCodeFromDeviceName(name?: string | null): string | null {
  if (!name) return null;
  const match = name.trim().toUpperCase().match(/\b([RC])-?0?(\d{1,2})\b/);
  if (!match) return null;
  const prefix = match[1];
  const num = parseInt(match[2], 10);
  if (!Number.isFinite(num)) return null;
  return `${prefix}-${num < 10 ? `0${num}` : num}`;
}

export function getTodayRdIsoDate(): string {
  const now = new Date();
  const rd = new Date(now.getTime() - 4 * 60 * 60 * 1000);
  return rd.toISOString().slice(0, 10);
}

export function formatRawRdTime(rawTime?: string | null): string {
  if (!rawTime) return '—';
  // Formato NSWOX: "2026-12-04 08:34:06" o ISO
  const match = rawTime.match(/(\d{2}):(\d{2})(?::(\d{2}))?/);
  if (!match) return rawTime;
  const hh = parseInt(match[1], 10);
  const mm = match[2];
  const period = hh >= 12 ? 'p. m.' : 'a. m.';
  const h12 = hh % 12 === 0 ? 12 : hh % 12;
  return `${h12}:${mm} ${period}`;
}
