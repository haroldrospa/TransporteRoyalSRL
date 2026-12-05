import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { supabase } from '@/integrations/supabase/client';
import { toast } from '@/hooks/use-toast';
import {
  Video,
  VideoOff,
  Settings2,
  Maximize2,
  ChevronDown,
  ChevronUp,
  Power,
  BatteryCharging,
  Battery,
  Satellite,
  Gauge,
  Compass,
  Clock,
  Hash,
  Loader2,
  Truck,
  GripHorizontal,
} from 'lucide-react';
import {
  GpsCamion,
  GPS_STATUS_META,
  VehicleCamerasConfig,
  FleetCamerasMap,
  formatEsDoTime,
} from './gpsTypes';

const CAMERAS_SETTING_KEY = 'monitoreo_vehiculo_camaras';
const CAMERAS_LOCAL_KEY = 'royal_monitoreo_vehiculo_camaras_v1';
const DOCK_HEIGHT_LOCAL_KEY = 'royal_monitoreo_dock_height_v1';
const DEFAULT_DOCK_HEIGHT = 132;
const MIN_DOCK_HEIGHT = 96;
const MAX_DOCK_HEIGHT = 460;

interface GpsVehiculoDockProps {
  camion: GpsCamion | null;
}

type CameraSlotKey = 'delantera' | 'interior' | 'trasera';

const CAMERA_SLOTS: Array<{
  key: CameraSlotKey;
  channel: string;
  label: string;
  placeholder: string;
}> = [
  {
    key: 'delantera',
    channel: 'CH1',
    label: 'Delantera',
    placeholder: 'URL stream cámara delantera (HLS, MP4, MJPEG o iframe)...',
  },
  {
    key: 'interior',
    channel: 'CH2',
    label: 'Interior',
    placeholder: 'URL stream cámara de cabina/interior...',
  },
  {
    key: 'trasera',
    channel: 'CH3',
    label: 'Trasera',
    placeholder: 'URL stream cámara trasera / carga...',
  },
];

function getCompassLabel(deg: number): string {
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'];
  const idx = Math.round((((deg % 360) + 360) % 360) / 45) % 8;
  return dirs[idx];
}

function detectStreamKind(url: string): 'video' | 'image' | 'iframe' {
  const lower = url.trim().toLowerCase();
  if (/\.(mp4|webm|ogg)(\?.*)?$/.test(lower)) return 'video';
  if (/\.(jpg|jpeg|png|webp|gif|mjpg|mjpeg)(\?.*)?$/.test(lower) || lower.includes('mjpeg') || lower.includes('snapshot')) {
    return 'image';
  }
  return 'iframe';
}

const SpeedometerGauge: React.FC<{ speed: number; heading: number; motor: boolean | null }> = ({
  speed,
  heading,
  motor,
}) => {
  const maxSpeed = 140;
  const clamped = Math.max(0, Math.min(maxSpeed, speed || 0));
  const ratio = clamped / maxSpeed;
  // Ángulo de aguja de -90deg (izquierda, 0 km/h) a +90deg (derecha, 140 km/h)
  const needleAngle = -90 + ratio * 180;

  const arcColor =
    clamped === 0
      ? '#94a3b8'
      : clamped <= 60
      ? '#16a34a'
      : clamped <= 90
      ? '#2563eb'
      : clamped <= 110
      ? '#f59e0b'
      : '#dc2626';

  // Longitud del semicírculo de radio 46 = pi * 46 ≈ 144.51
  const radius = 46;
  const arcLen = Math.PI * radius;
  const dashOffset = arcLen * (1 - ratio);

  return (
    <div className="flex flex-col items-center justify-center rounded-lg bg-slate-950 text-white px-2 py-1.5 border border-slate-800 relative h-full min-h-[112px]">
      <div className="w-full flex items-center justify-between text-[9px] text-slate-400 uppercase tracking-wider font-semibold">
        <span className="inline-flex items-center gap-1">
          <Gauge className="h-2.5 w-2.5 text-royal-yellow" />
          Velocímetro
        </span>
        <span className="inline-flex items-center gap-0.5 text-slate-300">
          <Compass className="h-2.5 w-2.5 text-sky-400" />
          {Math.round(heading)}° {getCompassLabel(heading)}
        </span>
      </div>

      <div className="relative w-[116px] h-[64px] flex items-end justify-center mt-0.5">
        <svg viewBox="0 0 120 68" className="w-full h-full overflow-visible">
          {/* Arco base */}
          <path
            d="M 14 60 A 46 46 0 0 1 106 60"
            fill="none"
            stroke="#1e293b"
            strokeWidth="9"
            strokeLinecap="round"
          />
          {/* Arco de progreso */}
          <path
            d="M 14 60 A 46 46 0 0 1 106 60"
            fill="none"
            stroke={arcColor}
            strokeWidth="9"
            strokeLinecap="round"
            strokeDasharray={arcLen}
            strokeDashoffset={dashOffset}
            style={{ transition: 'stroke-dashoffset 0.5s ease, stroke 0.3s ease' }}
          />
          {/* Marcas de escala */}
          <text x="10" y="66" fill="#64748b" fontSize="7" fontWeight="700">0</text>
          <text x="53" y="10" fill="#64748b" fontSize="7" fontWeight="700">70</text>
          <text x="98" y="66" fill="#64748b" fontSize="7" fontWeight="700">140</text>

          {/* Aguja animada */}
          <g
            style={{
              transform: `rotate(${needleAngle}deg)`,
              transformOrigin: '60px 60px',
              transition: 'transform 0.5s cubic-bezier(0.22, 1, 0.36, 1)',
            }}
          >
            <line x1="60" y1="60" x2="60" y2="22" stroke="#F5B942" strokeWidth="2.4" strokeLinecap="round" />
            <circle cx="60" cy="60" r="4" fill="#F5B942" stroke="#0A1F44" strokeWidth="1.5" />
          </g>
        </svg>
      </div>

      <div className="flex items-baseline gap-1 -mt-1">
        <span className="text-lg font-extrabold tracking-tight leading-none" style={{ color: clamped > 0 ? '#ffffff' : '#cbd5e1' }}>
          {clamped}
        </span>
        <span className="text-[10px] font-semibold text-slate-400">km/h</span>
        {motor !== null && (
          <span
            className={`ml-1.5 text-[9px] font-bold px-1.5 py-0 rounded-full ${
              motor ? 'bg-emerald-500/20 text-emerald-300' : 'bg-slate-800 text-slate-400'
            }`}
          >
            {motor ? 'ACC ON' : 'ACC OFF'}
          </span>
        )}
      </div>
    </div>
  );
};

export const GpsVehiculoDock: React.FC<GpsVehiculoDockProps> = ({ camion }) => {
  const [collapsed, setCollapsed] = useState(false);
  const [dockHeight, setDockHeight] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem(DOCK_HEIGHT_LOCAL_KEY));
      if (Number.isFinite(saved) && saved >= MIN_DOCK_HEIGHT && saved <= MAX_DOCK_HEIGHT) {
        return saved;
      }
    } catch {
      // Safe ignore
    }
    return DEFAULT_DOCK_HEIGHT;
  });
  const [isResizing, setIsResizing] = useState(false);
  const dragStartRef = useRef<{ startY: number; startHeight: number } | null>(null);

  const [camerasMap, setCamerasMap] = useState<FleetCamerasMap>(() => {
    try {
      const raw = localStorage.getItem(CAMERAS_LOCAL_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  });

  // Manejo de arrastre vertical para agrandar o encoger las cámaras y el tablero
  const handleResizeStart = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      e.preventDefault();
      if (collapsed) {
        setCollapsed(false);
      }
      dragStartRef.current = {
        startY: e.clientY,
        startHeight: collapsed ? DEFAULT_DOCK_HEIGHT : dockHeight,
      };
      setIsResizing(true);
    },
    [collapsed, dockHeight]
  );

  useEffect(() => {
    if (!isResizing) return;

    const handlePointerMove = (e: PointerEvent) => {
      if (!dragStartRef.current) return;
      const deltaY = dragStartRef.current.startY - e.clientY;
      // Limitar al 68% del alto de ventana para no tapar el mapa por completo
      const dynamicMax = Math.min(MAX_DOCK_HEIGHT, Math.max(220, Math.round(window.innerHeight * 0.58)));
      const nextHeight = Math.max(
        MIN_DOCK_HEIGHT,
        Math.min(dynamicMax, Math.round(dragStartRef.current.startHeight + deltaY))
      );
      setDockHeight(nextHeight);
    };

    const handlePointerUp = () => {
      setIsResizing(false);
      dragStartRef.current = null;
      setDockHeight((curr) => {
        try {
          localStorage.setItem(DOCK_HEIGHT_LOCAL_KEY, String(curr));
        } catch {
          // Safe ignore
        }
        return curr;
      });
    };

    document.body.style.cursor = 'row-resize';
    document.body.style.userSelect = 'none';
    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerUp);

    return () => {
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerUp);
    };
  }, [isResizing]);

  const [isConfigOpen, setIsConfigOpen] = useState(false);
  const [isSavingCams, setIsSavingCams] = useState(false);
  const [draftDelantera, setDraftDelantera] = useState('');
  const [draftInterior, setDraftInterior] = useState('');
  const [draftTrasera, setDraftTrasera] = useState('');
  const [expandedCamera, setExpandedCamera] = useState<{
    slot: (typeof CAMERA_SLOTS)[number];
    url: string;
  } | null>(null);

  // Cargar configuración persistente de cámaras desde Supabase settings
  useEffect(() => {
    let mounted = true;
    supabase
      .from('settings')
      .select('value')
      .eq('id', CAMERAS_SETTING_KEY)
      .maybeSingle()
      .then(({ data }) => {
        if (!mounted || !data?.value) return;
        try {
          const parsed = JSON.parse(data.value) as FleetCamerasMap;
          if (parsed && typeof parsed === 'object') {
            setCamerasMap(parsed);
            localStorage.setItem(CAMERAS_LOCAL_KEY, JSON.stringify(parsed));
          }
        } catch {
          // Safe ignore
        }
      });
    return () => {
      mounted = false;
    };
  }, []);

  const deviceKey = camion ? String(camion.id) : '';
  const currentCams: VehicleCamerasConfig = deviceKey ? camerasMap[deviceKey] || {} : {};

  const openConfigDialog = useCallback(() => {
    if (!camion) return;
    const cfg = camerasMap[String(camion.id)] || {};
    setDraftDelantera(cfg.delantera || '');
    setDraftInterior(cfg.interior || '');
    setDraftTrasera(cfg.trasera || '');
    setIsConfigOpen(true);
  }, [camion, camerasMap]);

  const handleSaveCameras = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!camion) return;

    const key = String(camion.id);
    const nextConfig: VehicleCamerasConfig = {
      delantera: draftDelantera.trim() || undefined,
      interior: draftInterior.trim() || undefined,
      trasera: draftTrasera.trim() || undefined,
    };

    const updatedMap: FleetCamerasMap = { ...camerasMap, [key]: nextConfig };
    setIsSavingCams(true);

    try {
      setCamerasMap(updatedMap);
      localStorage.setItem(CAMERAS_LOCAL_KEY, JSON.stringify(updatedMap));

      const { error } = await supabase.from('settings').upsert({
        id: CAMERAS_SETTING_KEY,
        value: JSON.stringify(updatedMap),
        updated_at: new Date().toISOString(),
      });

      if (error) {
        console.warn('No se pudo guardar en Supabase settings, guardado localmente:', error);
      }

      toast({
        title: 'Cámaras actualizadas',
        description: `Se guardaron los enlaces de cámara para ${camion.nombre}.`,
      });
      setIsConfigOpen(false);
    } finally {
      setIsSavingCams(false);
    }
  };

  if (!camion) {
    return (
      <Card className="border border-slate-200/90 dark:border-slate-800 shadow-2xs bg-white dark:bg-slate-900 rounded-xl px-3 py-2 flex items-center justify-between text-xs text-slate-500 shrink-0">
        <div className="flex items-center gap-2">
          <Truck className="h-4 w-4 text-royal-blue" />
          <span>Selecciona un vehículo en el mapa o en la lista para ver su tablero, datos y cámaras.</span>
        </div>
      </Card>
    );
  }

  const meta = GPS_STATUS_META[camion.estado] || GPS_STATUS_META.offline;

  return (
    <>
      <Card className="border border-slate-200/90 dark:border-slate-800 shadow-sm bg-white dark:bg-slate-900 rounded-xl overflow-hidden shrink-0">
        {/* Controlador arrastrable superior para agrandar o encoger las cámaras */}
        <div
          onPointerDown={handleResizeStart}
          onDoubleClick={() => {
            setCollapsed(false);
            setDockHeight(DEFAULT_DOCK_HEIGHT);
            try {
              localStorage.setItem(DOCK_HEIGHT_LOCAL_KEY, String(DEFAULT_DOCK_HEIGHT));
            } catch {
              // Safe ignore
            }
          }}
          role="separator"
          aria-orientation="horizontal"
          aria-label="Arrastra para ajustar el tamaño de las cámaras"
          title="Arrastra arriba o abajo para cambiar el tamaño de las cámaras (doble clic para restablecer)"
          className={`h-2.5 w-full cursor-row-resize flex items-center justify-center transition-colors touch-none select-none ${
            isResizing
              ? 'bg-royal-blue/20 dark:bg-royal-yellow/25'
              : 'bg-slate-100/80 dark:bg-slate-800/90 hover:bg-royal-blue/15 dark:hover:bg-royal-yellow/20'
          }`}
        >
          <GripHorizontal
            className={`h-3.5 w-5 transition-colors ${
              isResizing
                ? 'text-royal-blue dark:text-royal-yellow'
                : 'text-slate-400 hover:text-royal-blue'
            }`}
          />
        </div>

        {/* Barra superior compacta del dock */}
        <div className="px-3 py-1 bg-slate-50/90 dark:bg-slate-800/70 border-b border-slate-200/70 dark:border-slate-800 flex items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 min-w-0">
            <span
              className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                camion.estado === 'online' ? 'animate-pulse' : ''
              }`}
              style={{ backgroundColor: meta.color }}
            />
            <span className="font-bold text-slate-900 dark:text-slate-100 truncate">
              {camion.nombre}
            </span>
            <span
              className={`hidden sm:inline-flex items-center px-2 py-0 rounded-full text-[10px] font-semibold border ${meta.bgSoft} ${meta.textColor} ${meta.borderColor}`}
            >
              {meta.label}
            </span>
            {camion.placa && (
              <span className="hidden md:inline-flex items-center gap-1 px-1.5 py-0 rounded bg-slate-200/70 dark:bg-slate-700 text-[10px] font-mono font-bold text-slate-700 dark:text-slate-200">
                {camion.placa}
              </span>
            )}
            <span className="hidden xl:inline-flex items-center gap-1 text-[10px] text-slate-400">
              <Clock className="h-2.5 w-2.5" />
              {formatEsDoTime(camion.actualizado)}
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={openConfigDialog}
              className="h-6 px-2 text-[10px] font-semibold bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700"
              title="Configurar URLs de cámaras de este vehículo"
            >
              <Settings2 className="h-3 w-3 mr-1 text-royal-blue dark:text-royal-yellow" />
              <span className="hidden sm:inline">Cámaras</span>
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setCollapsed((v) => !v)}
              className="h-6 px-1.5 text-[10px] text-slate-500 hover:text-slate-900"
              title={collapsed ? 'Expandir tablero y cámaras' : 'Minimizar tablero y cámaras'}
            >
              {collapsed ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
            </Button>
          </div>
        </div>

        {/* Contenido horizontal: Velocímetro + Datos del Vehículo + 3 Cámaras (altura ajustable arrastrando) */}
        {!collapsed && (() => {
          const isWideCamerasMode = dockHeight > 190;
          const cameraBoxHeight = isWideCamerasMode ? Math.max(150, dockHeight - 36) : dockHeight;

          return isWideCamerasMode ? (
            <div className="p-2 flex flex-col gap-1.5">
              {/* Tira compacta de velocímetro + telemetría cuando las cámaras están agrandadas */}
              <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1 rounded-lg bg-slate-950 text-white border border-slate-800 text-[11px]">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="inline-flex items-center gap-1 font-extrabold text-royal-yellow">
                    <Gauge className="h-3.5 w-3.5" />
                    {camion.velocidad} km/h
                  </span>
                  <span className="inline-flex items-center gap-1 text-slate-300">
                    <Compass className="h-3 w-3 text-sky-400" />
                    {Math.round(camion.rumbo)}° {getCompassLabel(camion.rumbo)}
                  </span>
                  <span className={camion.motor ? 'text-emerald-400 font-semibold' : 'text-slate-400'}>
                    Ignición: {camion.motor === true ? 'ON' : camion.motor === false ? 'OFF' : '—'}
                  </span>
                  <span className="text-slate-300">
                    Bat: <strong>{camion.bateria !== null && camion.bateria !== undefined ? `${camion.bateria}%` : '—'}</strong>
                    {camion.corriente ? ' ⚡' : ''}
                  </span>
                  <span className="text-slate-300">
                    Odo: <strong>{camion.odometroKm !== null && camion.odometroKm !== undefined ? `${camion.odometroKm.toLocaleString('es-DO')} km` : '—'}</strong>
                  </span>
                  <span className="hidden sm:inline text-slate-300">
                    Sat: <strong>{camion.satelites ?? '—'}</strong>
                  </span>
                  {camion.placa && (
                    <span className="hidden md:inline font-mono text-royal-yellow font-bold">
                      {camion.placa}
                    </span>
                  )}
                </div>
                <span className="text-[10px] text-slate-400">
                  {camion.estado === 'online' ? 'En marcha' : camion.detenido ? `Detenido: ${camion.detenido}` : ''}
                </span>
              </div>

              {/* 3 Cámaras panorámicas a todo el ancho */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {CAMERA_SLOTS.map((slot) => {
                  const url = currentCams[slot.key] || '';
                  const hasStream = Boolean(url);
                  const streamKind = hasStream ? detectStreamKind(url) : null;

                  return (
                    <div
                      key={slot.key}
                      style={{ height: `${cameraBoxHeight}px` }}
                      className="group relative rounded-lg bg-slate-950 border border-slate-800 overflow-hidden flex flex-col justify-center items-center"
                    >
                      {hasStream ? (
                        streamKind === 'video' ? (
                          <video src={url} autoPlay muted loop playsInline className="w-full h-full object-cover" />
                        ) : streamKind === 'image' ? (
                          <img src={url} alt={`Cámara ${slot.label} - ${camion.nombre}`} className="w-full h-full object-cover" />
                        ) : (
                          <iframe
                            src={url}
                            title={`Cámara ${slot.label} - ${camion.nombre}`}
                            className={`w-full h-full border-0 ${isResizing ? 'pointer-events-none' : ''}`}
                            allow="autoplay; fullscreen"
                          />
                        )
                      ) : (
                        <button
                          type="button"
                          onClick={openConfigDialog}
                          className="w-full h-full flex flex-col items-center justify-center gap-1.5 text-slate-500 hover:text-slate-300 transition-colors cursor-pointer bg-[radial-gradient(circle_at_center,rgba(30,41,59,0.55)_0%,rgba(2,6,23,1)_100%)] p-2"
                          title={`Configurar cámara ${slot.label.toLowerCase()} de ${camion.nombre}`}
                        >
                          <VideoOff className="h-6 w-6 opacity-70 group-hover:text-royal-yellow transition-colors" />
                          <span className="text-xs font-semibold text-slate-300 group-hover:text-white">
                            Cámara {slot.label}
                          </span>
                          <span className="text-[10px] text-slate-500 group-hover:text-royal-yellow/90">
                            Clic para conectar transmisión
                          </span>
                        </button>
                      )}

                      <div className="pointer-events-none absolute top-1.5 left-2 right-2 flex items-center justify-between">
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-black/70 backdrop-blur-[2px] text-[10px] font-bold text-white tracking-wide">
                          <span className={`w-1.5 h-1.5 rounded-full ${hasStream ? 'bg-red-500 animate-pulse' : 'bg-slate-500'}`} />
                          {slot.channel} · {slot.label}
                        </span>
                        {hasStream && (
                          <button
                            type="button"
                            onClick={() => setExpandedCamera({ slot, url })}
                            className="pointer-events-auto p-1 rounded bg-black/70 hover:bg-royal-blue text-white transition-colors cursor-pointer"
                            title={`Ampliar cámara ${slot.label}`}
                          >
                            <Maximize2 className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="p-2 grid grid-cols-1 md:grid-cols-12 gap-2 items-stretch">
              {/* 1. Tablero de Velocidad */}
              <div
                className="md:col-span-3 xl:col-span-2 flex flex-col"
                style={{ minHeight: `${Math.min(dockHeight, 150)}px` }}
              >
                <SpeedometerGauge
                  speed={camion.velocidad}
                  heading={camion.rumbo}
                  motor={camion.motor}
                />
              </div>

              {/* 2. Datos del Vehículo (Telemetría real NSWOX) */}
              <div className="md:col-span-4 xl:col-span-4 grid grid-cols-3 sm:grid-cols-3 md:grid-cols-2 xl:grid-cols-3 gap-1.5">
                {/* Ignición / Motor */}
                <div className="rounded-lg border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 px-2 py-1.5 flex flex-col justify-between">
                  <span className="text-[9px] font-semibold text-slate-400 uppercase flex items-center gap-1">
                    <Power className="h-2.5 w-2.5 text-emerald-500" />
                    Ignición
                  </span>
                  <span
                    className={`text-xs font-bold leading-tight ${
                      camion.motor === true
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : camion.motor === false
                        ? 'text-slate-600 dark:text-slate-300'
                        : 'text-slate-400'
                    }`}
                  >
                    {camion.motor === true ? 'Encendido' : camion.motor === false ? 'Apagado' : 'Sin dato'}
                  </span>
                </div>

                {/* Batería */}
                <div className="rounded-lg border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 px-2 py-1.5 flex flex-col justify-between">
                  <span className="text-[9px] font-semibold text-slate-400 uppercase flex items-center gap-1">
                    {camion.corriente ? (
                      <BatteryCharging className="h-2.5 w-2.5 text-emerald-500" />
                    ) : (
                      <Battery className="h-2.5 w-2.5 text-amber-500" />
                    )}
                    Batería
                  </span>
                  <span className="text-xs font-bold text-slate-900 dark:text-slate-100 leading-tight">
                    {camion.bateria !== null && camion.bateria !== undefined ? `${camion.bateria}%` : '—'}
                    {camion.corriente !== null && camion.corriente !== undefined && (
                      <span className="text-[9px] font-semibold text-emerald-600 ml-1">
                        {camion.corriente ? '⚡' : ''}
                      </span>
                    )}
                  </span>
                </div>

                {/* Odómetro */}
                <div className="rounded-lg border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 px-2 py-1.5 flex flex-col justify-between">
                  <span className="text-[9px] font-semibold text-slate-400 uppercase flex items-center gap-1">
                    <Gauge className="h-2.5 w-2.5 text-royal-blue dark:text-royal-yellow" />
                    Odómetro
                  </span>
                  <span className="text-xs font-bold text-slate-900 dark:text-slate-100 leading-tight truncate">
                    {camion.odometroKm !== null && camion.odometroKm !== undefined
                      ? `${camion.odometroKm.toLocaleString('es-DO')} km`
                      : '—'}
                  </span>
                </div>

                {/* Satélites GPS */}
                <div className="rounded-lg border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 px-2 py-1.5 flex flex-col justify-between">
                  <span className="text-[9px] font-semibold text-slate-400 uppercase flex items-center gap-1">
                    <Satellite className="h-2.5 w-2.5 text-sky-500" />
                    Satélites
                  </span>
                  <span className="text-xs font-bold text-slate-900 dark:text-slate-100 leading-tight">
                    {camion.satelites !== null && camion.satelites !== undefined
                      ? `${camion.satelites} sat`
                      : '—'}
                  </span>
                </div>

                {/* Placa */}
                <div className="rounded-lg border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 px-2 py-1.5 flex flex-col justify-between">
                  <span className="text-[9px] font-semibold text-slate-400 uppercase flex items-center gap-1">
                    <Hash className="h-2.5 w-2.5 text-slate-400" />
                    Placa
                  </span>
                  <span className="text-xs font-bold font-mono text-slate-900 dark:text-slate-100 leading-tight truncate">
                    {camion.placa || 'Sin placa'}
                  </span>
                </div>

                {/* Tiempo detenido */}
                <div className="rounded-lg border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 px-2 py-1.5 flex flex-col justify-between">
                  <span className="text-[9px] font-semibold text-slate-400 uppercase flex items-center gap-1">
                    <Clock className="h-2.5 w-2.5 text-amber-500" />
                    Detenido
                  </span>
                  <span className="text-xs font-bold text-slate-900 dark:text-slate-100 leading-tight truncate">
                    {camion.estado === 'online' ? 'En marcha' : camion.detenido || '—'}
                  </span>
                </div>
              </div>

              {/* 3. Tres Cámaras Horizontales: Delantera · Interior · Trasera */}
              <div className="md:col-span-5 xl:col-span-6 grid grid-cols-3 gap-1.5">
                {CAMERA_SLOTS.map((slot) => {
                  const url = currentCams[slot.key] || '';
                  const hasStream = Boolean(url);
                  const streamKind = hasStream ? detectStreamKind(url) : null;

                  return (
                    <div
                      key={slot.key}
                      style={{ height: `${dockHeight}px` }}
                      className="group relative rounded-lg bg-slate-950 border border-slate-800 overflow-hidden flex flex-col justify-center items-center transition-[border-color]"
                    >
                      {hasStream ? (
                        streamKind === 'video' ? (
                          <video src={url} autoPlay muted loop playsInline className="w-full h-full object-cover" />
                        ) : streamKind === 'image' ? (
                          <img src={url} alt={`Cámara ${slot.label} - ${camion.nombre}`} className="w-full h-full object-cover" />
                        ) : (
                          <iframe
                            src={url}
                            title={`Cámara ${slot.label} - ${camion.nombre}`}
                            className={`w-full h-full border-0 ${isResizing ? 'pointer-events-none' : ''}`}
                            allow="autoplay; fullscreen"
                          />
                        )
                      ) : (
                        <button
                          type="button"
                          onClick={openConfigDialog}
                          className="w-full h-full flex flex-col items-center justify-center gap-1 text-slate-500 hover:text-slate-300 transition-colors cursor-pointer bg-[radial-gradient(circle_at_center,rgba(30,41,59,0.55)_0%,rgba(2,6,23,1)_100%)] p-2"
                          title={`Configurar cámara ${slot.label.toLowerCase()} de ${camion.nombre}`}
                        >
                          <VideoOff className="h-4 w-4 opacity-70 group-hover:text-royal-yellow transition-colors" />
                          <span className="text-[10px] font-semibold text-slate-400 group-hover:text-white leading-tight text-center">
                            {slot.label}
                          </span>
                          <span className="text-[9px] text-slate-600 group-hover:text-royal-yellow/90">
                            Conectar cámara
                          </span>
                        </button>
                      )}

                      <div className="pointer-events-none absolute top-1 left-1.5 right-1.5 flex items-center justify-between">
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-black/65 backdrop-blur-[2px] text-[9px] font-bold text-white tracking-wide">
                          <span className={`w-1.5 h-1.5 rounded-full ${hasStream ? 'bg-red-500 animate-pulse' : 'bg-slate-500'}`} />
                          {slot.channel} · {slot.label}
                        </span>
                        {hasStream && (
                          <button
                            type="button"
                            onClick={() => setExpandedCamera({ slot, url })}
                            className="pointer-events-auto p-1 rounded bg-black/65 hover:bg-royal-blue text-white transition-colors cursor-pointer"
                            title={`Ampliar cámara ${slot.label}`}
                          >
                            <Maximize2 className="h-2.5 w-2.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })()}
      </Card>

      {/* Modal para configurar URLs de las 3 cámaras por vehículo */}
      <Dialog open={isConfigOpen} onOpenChange={setIsConfigOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-royal-blue dark:text-white flex items-center gap-2">
              <Video className="h-4 w-4 text-royal-blue dark:text-royal-yellow" />
              Cámaras de {camion.nombre}
            </DialogTitle>
            <DialogDescription className="text-xs">
              Asocia las URLs de transmisión en vivo (MDVR, dashcam, HLS/iframe, MP4 o MJPEG) para las 3 vistas de este vehículo.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSaveCameras} className="space-y-3 pt-2">
            <div className="space-y-1">
              <Label htmlFor="cam-delantera" className="text-xs font-semibold">
                CH1 · Cámara Delantera
              </Label>
              <Input
                id="cam-delantera"
                placeholder={CAMERA_SLOTS[0].placeholder}
                value={draftDelantera}
                onChange={(e) => setDraftDelantera(e.target.value)}
                className="text-xs h-8"
              />
            </div>

            <div className="space-y-1">
              <Label htmlFor="cam-interior" className="text-xs font-semibold">
                CH2 · Cámara Interior (Cabina)
              </Label>
              <Input
                id="cam-interior"
                placeholder={CAMERA_SLOTS[1].placeholder}
                value={draftInterior}
                onChange={(e) => setDraftInterior(e.target.value)}
                className="text-xs h-8"
              />
            </div>

            <div className="space-y-1">
              <Label htmlFor="cam-trasera" className="text-xs font-semibold">
                CH3 · Cámara Trasera (Carga)
              </Label>
              <Input
                id="cam-trasera"
                placeholder={CAMERA_SLOTS[2].placeholder}
                value={draftTrasera}
                onChange={(e) => setDraftTrasera(e.target.value)}
                className="text-xs h-8"
              />
            </div>

            <DialogFooter className="pt-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setIsConfigOpen(false)}>
                Cancelar
              </Button>
              <Button
                type="submit"
                size="sm"
                disabled={isSavingCams}
                className="bg-royal-blue hover:bg-royal-blue/90 text-white font-semibold"
              >
                {isSavingCams ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
                    Guardando...
                  </>
                ) : (
                  'Guardar cámaras'
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Modal ampliado de una cámara */}
      <Dialog open={Boolean(expandedCamera)} onOpenChange={() => setExpandedCamera(null)}>
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle className="text-sm font-bold flex items-center gap-2">
              <Video className="h-4 w-4 text-red-500" />
              {camion.nombre} — {expandedCamera?.slot.channel} · Cámara {expandedCamera?.slot.label}
            </DialogTitle>
          </DialogHeader>
          {expandedCamera && (
            <div className="w-full aspect-video rounded-lg overflow-hidden bg-slate-950 border border-slate-800">
              {detectStreamKind(expandedCamera.url) === 'video' ? (
                <video
                  src={expandedCamera.url}
                  autoPlay
                  muted
                  loop
                  controls
                  playsInline
                  className="w-full h-full object-contain"
                />
              ) : detectStreamKind(expandedCamera.url) === 'image' ? (
                <img
                  src={expandedCamera.url}
                  alt={expandedCamera.slot.label}
                  className="w-full h-full object-contain"
                />
              ) : (
                <iframe
                  src={expandedCamera.url}
                  title={expandedCamera.slot.label}
                  className="w-full h-full border-0"
                  allow="autoplay; fullscreen"
                />
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
};
