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
  actualizado: string | null;
}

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
