import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import {
  Route,
  LocateFixed,
  Maximize2,
  Minimize2,
  Play,
  Pause,
  MapPin,
  PackageCheck,
  Loader2,
  Gauge,
  Clock,
} from 'lucide-react';
import {
  GpsRecorridoPunto,
  GpsRecorridoParada,
  RecorridoEntregaMarker,
  RD_CENTER,
  RD_DEFAULT_ZOOM,
  escapeHtml,
  formatRawRdTime,
} from './gpsTypes';

function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function calcBearingDeg(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const toDeg = (r: number) => (r * 180) / Math.PI;
  const dLng = toRad(lng2 - lng1);
  const y = Math.sin(dLng) * Math.cos(toRad(lat2));
  const x =
    Math.cos(toRad(lat1)) * Math.sin(toRad(lat2)) -
    Math.sin(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.cos(dLng);
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

function createDirectionArrowIcon(bearing: number, color: string): L.DivIcon {
  const html = `
    <div style="
      width:14px;height:14px;
      display:flex;align-items:center;justify-content:center;
      transform:rotate(${bearing}deg);
      pointer-events:none;
    ">
      <div style="
        width:0;height:0;
        border-left:4px solid transparent;
        border-right:4px solid transparent;
        border-bottom:8px solid ${color};
        filter:drop-shadow(0 0 1px #ffffff);
      "></div>
    </div>
  `;
  return L.divIcon({
    html,
    className: 'custom-leaflet-marker',
    iconSize: [14, 14],
    iconAnchor: [7, 7],
  });
}

function createEndpointPillIcon(
  kind: 'inicio' | 'fin',
  timeLabel?: string,
  offsetX = 0
): L.DivIcon {
  const isStart = kind === 'inicio';
  const bg = isStart ? '#059669' : '#0A1F44';
  const border = isStart ? '#ffffff' : '#F5B942';
  const dot = isStart ? '#a7f3d0' : '#F5B942';
  const title = isStart ? 'INICIO' : 'FIN';
  const sub = timeLabel ? ` · ${escapeHtml(timeLabel)}` : '';

  const html = `
    <div style="
      position:relative;
      transform:translate(${offsetX}px, -100%);
      display:inline-flex;
      flex-direction:column;
      align-items:center;
      pointer-events:auto;
      cursor:pointer;
    ">
      <div style="
        background:${bg};
        color:#ffffff;
        border:2px solid ${border};
        border-radius:9999px;
        padding:3px 9px;
        font-family:system-ui,-apple-system,sans-serif;
        font-size:11px;
        font-weight:800;
        letter-spacing:0.02em;
        white-space:nowrap;
        display:inline-flex;
        align-items:center;
        gap:5px;
        box-shadow:0 3px 10px rgba(0,0,0,0.35);
      ">
        <span style="width:7px;height:7px;border-radius:9999px;background:${dot};display:inline-block;"></span>
        <span>${title}${sub}</span>
      </div>
      <div style="
        width:0;height:0;
        border-left:6px solid transparent;
        border-right:6px solid transparent;
        border-top:7px solid ${bg};
        margin-top:-1px;
        filter:drop-shadow(0 1px 1px rgba(0,0,0,0.25));
      "></div>
    </div>
  `;

  return L.divIcon({
    html,
    className: 'custom-leaflet-marker',
    iconSize: [0, 0],
    iconAnchor: [0, 0],
    popupAnchor: [offsetX, -32],
  });
}

function createDeliveryDropIcon(
  farmacia: string,
  bultos: number,
  orderNumber?: number
): L.DivIcon {
  const bultosLabel = bultos === 1 ? '1 bulto' : `${bultos} bultos`;
  const badgeNum = orderNumber ? `#${orderNumber} · ` : '';

  const html = `
    <div style="position:relative;width:0;height:0;pointer-events:none;">
      <!-- Onda suave verde al caer el bulto -->
      <div
        class="royal-drop-ripple"
        style="
          position:absolute;
          left:0;top:0;
          width:28px;height:28px;
          border-radius:9999px;
          border:2.5px solid #16a34a;
          background:rgba(22,163,74,0.16);
        "
      ></div>

      <!-- Paquete/bulto minimalista cayendo -->
      <div
        class="royal-box-toss"
        style="
          position:absolute;
          left:-11px;top:-11px;
          width:22px;height:22px;
          display:flex;align-items:center;justify-content:center;
          filter:drop-shadow(0 2px 4px rgba(0,0,0,0.28));
        "
      >
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none">
          <path d="M12 2.5L20.5 7v10L12 21.5 3.5 17V7L12 2.5z" fill="#F5B942" stroke="#0A1F44" stroke-width="1.8" stroke-linejoin="round"/>
          <path d="M12 2.5V12m0 0l8.5-5M12 12L3.5 7m8.5 5v9.5" stroke="#0A1F44" stroke-width="1.5" stroke-linejoin="round"/>
          <path d="M7.8 4.8L16.2 9.4" stroke="#ffffff" stroke-width="1.6" stroke-linecap="round"/>
        </svg>
      </div>

      <!-- Etiqueta minimalista de farmacia y bultos -->
      <div
        class="royal-delivery-toast"
        style="
          position:absolute;
          left:0;top:-28px;
          background:rgba(255,255,255,0.97);
          color:#0f172a;
          border:1.5px solid #16a34a;
          border-radius:10px;
          padding:5px 10px;
          box-shadow:0 6px 18px rgba(15,23,42,0.22);
          white-space:nowrap;
          max-width:250px;
          font-family:system-ui,-apple-system,sans-serif;
          display:flex;
          flex-direction:column;
          gap:1px;
        "
      >
        <div style="font-size:11px;font-weight:800;color:#0A1F44;overflow:hidden;text-overflow:ellipsis;max-width:230px;">
          ${escapeHtml(badgeNum + farmacia)}
        </div>
        <div style="font-size:10.5px;font-weight:700;color:#15803d;display:flex;align-items:center;gap:4px;">
          <span style="display:inline-block;width:6px;height:6px;border-radius:9999px;background:#16a34a;"></span>
          <span>+${escapeHtml(bultosLabel)} entregado${bultos === 1 ? '' : 's'}</span>
        </div>
      </div>
    </div>
  `;

  return L.divIcon({
    html,
    className: 'custom-leaflet-marker',
    iconSize: [0, 0],
    iconAnchor: [0, 0],
  });
}

function parseRawNswoxTimeMs(rawTime?: string | null): number | null {
  if (!rawTime) return null;
  const ms = Date.parse(rawTime.replace(' ', 'T') + '-04:00');
  return Number.isFinite(ms) ? ms : null;
}

interface PlaybackDeliveryEvent {
  lat: number;
  lng: number;
  farmacia: string;
  bultos: number;
  orderNumber: number;
}

interface GpsRecorridoMapaProps {
  truckLabel: string;
  puntos: GpsRecorridoPunto[];
  inicio?: GpsRecorridoPunto | null;
  fin?: GpsRecorridoPunto | null;
  paradas: GpsRecorridoParada[];
  entregas: RecorridoEntregaMarker[];
  isLoading: boolean;
  focusPoint: { lat: number; lng: number; seq: number; label?: string } | null;
}

function createPinIcon(bg: string, text: string, size = 26, border = '#ffffff'): L.DivIcon {
  const html = `
    <div style="
      width:${size}px;
      height:${size}px;
      border-radius:9999px;
      background:${bg};
      color:#ffffff;
      border:2px solid ${border};
      display:flex;
      align-items:center;
      justify-content:center;
      font-size:${size >= 28 ? 11 : 10}px;
      font-weight:800;
      box-shadow:0 2px 6px rgba(0,0,0,0.32);
      line-height:1;
    ">${escapeHtml(text)}</div>
  `;
  return L.divIcon({
    html,
    className: 'custom-leaflet-marker',
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
    popupAnchor: [0, -(size / 2 + 2)],
  });
}

function createPlaybackIcon(heading: number): L.DivIcon {
  const html = `
    <div style="position:relative;width:36px;height:36px;display:flex;align-items:center;justify-content:center;">
      <div style="
        position:absolute;
        inset:0;
        transform:rotate(${heading}deg);
        pointer-events:none;
      ">
        <div style="
          position:absolute;
          top:-3px;
          left:50%;
          transform:translateX(-50%);
          width:0;height:0;
          border-left:5px solid transparent;
          border-right:5px solid transparent;
          border-bottom:8px solid #0A1F44;
        "></div>
      </div>
      <div style="
        width:28px;height:28px;border-radius:9999px;
        background:#0A1F44;border:2.5px solid #F5B942;
        display:flex;align-items:center;justify-content:center;
        box-shadow:0 3px 10px rgba(0,0,0,0.4);
      ">
        <span style="width:8px;height:8px;border-radius:9999px;background:#F5B942;"></span>
      </div>
    </div>
  `;
  return L.divIcon({
    html,
    className: 'custom-leaflet-marker',
    iconSize: [36, 36],
    iconAnchor: [18, 18],
  });
}

export const GpsRecorridoMapa: React.FC<GpsRecorridoMapaProps> = ({
  truckLabel,
  puntos,
  inicio = null,
  fin = null,
  paradas,
  entregas,
  isLoading,
  focusPoint,
}) => {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const routeLayerRef = useRef<L.LayerGroup | null>(null);
  const stopsLayerRef = useRef<L.LayerGroup | null>(null);
  const deliveriesLayerRef = useRef<L.LayerGroup | null>(null);
  const playbackMarkerRef = useRef<L.Marker | null>(null);
  const progressHaloLineRef = useRef<L.Polyline | null>(null);
  const progressMainLineRef = useRef<L.Polyline | null>(null);
  const fullArrowsLayerRef = useRef<L.LayerGroup | null>(null);
  const dropAnimMarkerRef = useRef<L.Marker | null>(null);
  const dropAnimTimerRef = useRef<number | null>(null);
  const startMarkerRef = useRef<L.Marker | null>(null);
  const endMarkerRef = useRef<L.Marker | null>(null);

  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showStops, setShowStops] = useState(true);
  const [showDeliveries, setShowDeliveries] = useState(true);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isProgressiveRoute, setIsProgressiveRoute] = useState(false);
  const [playIndex, setPlayIndex] = useState<number>(0);

  const hasGpsTrack = puntos.length >= 2;

  // Puntos de reproducción: exclusivamente el recorrido GPS real de NSWOX
  const playbackPoints = React.useMemo<GpsRecorridoPunto[]>(() => {
    return hasGpsTrack ? puntos : [];
  }, [hasGpsTrack, puntos]);

  const allRouteLatLngs = React.useMemo<[number, number][]>(
    () => playbackPoints.map((p) => [p.lat, p.lng]),
    [playbackPoints]
  );

  // Índice real de salida (cuando el camión empieza a moverse en el día)
  const startMovingIndex = React.useMemo(() => {
    if (playbackPoints.length === 0) return 0;
    if (inicio?.tiempo) {
      const idx = playbackPoints.findIndex((p) => p.tiempo === inicio.tiempo);
      if (idx >= 0) return idx;
    }
    const firstMoving = playbackPoints.findIndex((p) => p.velocidad > 3);
    return firstMoving >= 0 ? firstMoving : 0;
  }, [playbackPoints, inicio]);

  // Mapear cada parada entregada a su índice en playbackPoints (agrupando conduces de la misma farmacia)
  const deliveryEventsByIndex = React.useMemo<Map<number, PlaybackDeliveryEvent>>(() => {
    const map = new Map<number, PlaybackDeliveryEvent>();
    if (playbackPoints.length === 0) return map;

    const delivered = entregas.filter(
      (e) => e.estado === 'Entregado' && e.lat !== null && e.lng !== null
    );
    if (delivered.length === 0) return map;

    const ptTimes = playbackPoints.map((p) => parseRawNswoxTimeMs(p.tiempo));
    const hasTimes = ptTimes.some((t) => t !== null);
    let searchStartIdx = 0;

    for (const item of delivered) {
      if (item.lat === null || item.lng === null) continue;
      let bestIdx = -1;

      if (hasGpsTrack && hasTimes && item.horaEntrega) {
        const targetMs = Date.parse(item.horaEntrega);
        if (Number.isFinite(targetMs)) {
          let bestDiff = Infinity;
          for (let i = 0; i < ptTimes.length; i++) {
            const t = ptTimes[i];
            if (t === null) continue;
            const diff = Math.abs(t - targetMs);
            if (diff < bestDiff) {
              bestDiff = diff;
              bestIdx = i;
            }
          }
          if (bestDiff > 30 * 60 * 1000) bestIdx = -1;
        }
      }

      if (bestIdx === -1) {
        let bestDist = Infinity;
        for (let i = searchStartIdx; i < playbackPoints.length; i++) {
          const d = haversineKm(item.lat, item.lng, playbackPoints[i].lat, playbackPoints[i].lng);
          if (d < bestDist) {
            bestDist = d;
            bestIdx = i;
          }
        }
        // Si no estaba hacia adelante, buscar en toda la ruta
        if (bestDist > 0.6 && searchStartIdx > 0) {
          for (let i = 0; i < searchStartIdx; i++) {
            const d = haversineKm(item.lat, item.lng, playbackPoints[i].lat, playbackPoints[i].lng);
            if (d < bestDist) {
              bestDist = d;
              bestIdx = i;
            }
          }
        }
        if (bestIdx >= searchStartIdx) {
          searchStartIdx = bestIdx;
        }
      }

      if (bestIdx < 0) continue;

      // Agrupar si ya hay una entrega en el mismo índice o a <= 2 pasos para la misma farmacia
      let targetKey = bestIdx;
      for (const [k, existing] of map.entries()) {
        if (
          Math.abs(k - bestIdx) <= 2 &&
          existing.farmacia.toLowerCase() === item.razonSocial.toLowerCase()
        ) {
          targetKey = k;
          break;
        }
      }

      const existing = map.get(targetKey);
      if (existing) {
        existing.bultos += item.bultos;
      } else {
        map.set(targetKey, {
          lat: item.lat,
          lng: item.lng,
          farmacia: item.razonSocial,
          bultos: item.bultos,
          orderNumber: item.orderNumber,
        });
      }
    }

    return map;
  }, [entregas, playbackPoints, hasGpsTrack]);

  // Helper para lanzar la animación minimalista de 1.1s "tirando un bulto" sobre el punto
  const triggerDeliveryDropAnimation = React.useCallback((ev: PlaybackDeliveryEvent) => {
    const map = mapRef.current;
    if (!map) return;

    if (dropAnimTimerRef.current) {
      window.clearTimeout(dropAnimTimerRef.current);
      dropAnimTimerRef.current = null;
    }
    if (dropAnimMarkerRef.current) {
      dropAnimMarkerRef.current.remove();
      dropAnimMarkerRef.current = null;
    }

    const animMarker = L.marker([ev.lat, ev.lng], {
      icon: createDeliveryDropIcon(ev.farmacia, ev.bultos, ev.orderNumber),
      interactive: false,
      zIndexOffset: 1000,
    }).addTo(map);

    dropAnimMarkerRef.current = animMarker;
    dropAnimTimerRef.current = window.setTimeout(() => {
      if (dropAnimMarkerRef.current === animMarker) {
        animMarker.remove();
        dropAnimMarkerRef.current = null;
      }
      dropAnimTimerRef.current = null;
    }, 1150);
  }, []);

  // Reiniciar reproducción mostrando el recorrido completo antes de iniciar
  useEffect(() => {
    setIsPlaying(false);
    setIsProgressiveRoute(false);
    setPlayIndex(playbackPoints.length > 0 ? playbackPoints.length - 1 : 0);
  }, [playbackPoints]);

  // 1. Inicializar Leaflet
  useEffect(() => {
    if (!mapContainerRef.current || mapRef.current) return;
    if ((mapContainerRef.current as any)._leaflet_id) {
      delete (mapContainerRef.current as any)._leaflet_id;
    }

    const map = L.map(mapContainerRef.current, {
      center: RD_CENTER,
      zoom: RD_DEFAULT_ZOOM,
      zoomControl: true,
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    }).addTo(map);

    routeLayerRef.current = L.layerGroup().addTo(map);
    fullArrowsLayerRef.current = L.layerGroup().addTo(map);
    stopsLayerRef.current = L.layerGroup().addTo(map);
    deliveriesLayerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    const handleFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
      setTimeout(() => map.invalidateSize(), 120);
    };
    document.addEventListener('fullscreenchange', handleFsChange);

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined' && mapContainerRef.current) {
      resizeObserver = new ResizeObserver(() => map.invalidateSize());
      resizeObserver.observe(mapContainerRef.current);
    }

    const initTimer = setTimeout(() => map.invalidateSize(), 180);

    return () => {
      clearTimeout(initTimer);
      if (dropAnimTimerRef.current) {
        window.clearTimeout(dropAnimTimerRef.current);
        dropAnimTimerRef.current = null;
      }
      dropAnimMarkerRef.current?.remove();
      dropAnimMarkerRef.current = null;
      resizeObserver?.disconnect();
      document.removeEventListener('fullscreenchange', handleFsChange);
      try {
        map.remove();
      } catch {
        // Safe cleanup
      }
      mapRef.current = null;
      routeLayerRef.current = null;
      fullArrowsLayerRef.current = null;
      progressHaloLineRef.current = null;
      progressMainLineRef.current = null;
      stopsLayerRef.current = null;
      deliveriesLayerRef.current = null;
      playbackMarkerRef.current = null;
    };
  }, []);

  // 2. Dibujar EXCLUSIVAMENTE el recorrido GPS real de NSWOX + marcadores INICIO/FIN y flechas
  useEffect(() => {
    const map = mapRef.current;
    const layer = routeLayerRef.current;
    const arrowsLayer = fullArrowsLayerRef.current;
    if (!map || !layer || !arrowsLayer) return;

    layer.clearLayers();
    arrowsLayer.clearLayers();
    progressHaloLineRef.current = null;
    progressMainLineRef.current = null;
    if (playbackMarkerRef.current) {
      playbackMarkerRef.current.remove();
      playbackMarkerRef.current = null;
    }

    const latLngs: [number, number][] = hasGpsTrack ? puntos.map((p) => [p.lat, p.lng]) : [];
    const lineColor = '#1d4ed8';

    if (latLngs.length >= 2) {
      // Halo blanco para máximo contraste sobre calles (se actualiza progresivamente al reproducir)
      progressHaloLineRef.current = L.polyline(latLngs, {
        color: '#ffffff',
        weight: 7,
        opacity: 0.9,
        lineCap: 'round',
        lineJoin: 'round',
      }).addTo(layer);

      // Línea principal del recorrido GPS real (se actualiza progresivamente al reproducir)
      progressMainLineRef.current = L.polyline(latLngs, {
        color: lineColor,
        weight: 4,
        opacity: 0.95,
        lineCap: 'round',
        lineJoin: 'round',
      }).addTo(layer);

      // Flechas de dirección distribuidas a lo largo del recorrido GPS completo
      const arrowCount = Math.min(10, Math.max(2, Math.floor(latLngs.length / 40)));
      const step = Math.max(1, Math.floor(latLngs.length / (arrowCount + 1)));
      for (let i = step; i < latLngs.length - 1; i += step) {
        const a = latLngs[i];
        const b = latLngs[Math.min(i + 1, latLngs.length - 1)];
        if (a[0] === b[0] && a[1] === b[1]) continue;
        const bearing = calcBearingDeg(a[0], a[1], b[0], b[1]);
        L.marker(a, {
          icon: createDirectionArrowIcon(bearing, lineColor),
          interactive: false,
          zIndexOffset: 250,
        }).addTo(arrowsLayer);
      }
      if (!map.hasLayer(arrowsLayer)) {
        arrowsLayer.addTo(map);
      }
    }

    if (hasGpsTrack && puntos.length > 0) {
      const startPt = inicio || puntos[0];
      const endPt = fin || puntos[puntos.length - 1];
      const sameSpot = haversineKm(startPt.lat, startPt.lng, endPt.lat, endPt.lng) < 0.15;
      const startTimeStr = formatRawRdTime(startPt.tiempo);
      const endTimeStr = formatRawRdTime(endPt.tiempo);

      startMarkerRef.current = L.marker([startPt.lat, startPt.lng], {
        icon: createEndpointPillIcon('inicio', startTimeStr, sameSpot ? -52 : 0),
        zIndexOffset: 820,
      })
        .bindPopup(
          `<div style="font-family:system-ui,sans-serif;font-size:12px;">
            <strong style="color:#059669;">Inicio del recorrido (GPS)</strong><br/>
            <span>${escapeHtml(truckLabel)}</span><br/>
            <span style="color:#475569;">Hora de salida: <strong>${escapeHtml(startTimeStr)}</strong></span>
          </div>`
        )
        .addTo(layer);

      endMarkerRef.current = L.marker([endPt.lat, endPt.lng], {
        icon: createEndpointPillIcon('fin', endTimeStr, sameSpot ? 52 : 0),
        zIndexOffset: 850,
      })
        .bindPopup(
          `<div style="font-family:system-ui,sans-serif;font-size:12px;">
            <strong style="color:#0A1F44;">Fin del recorrido (GPS)</strong><br/>
            <span>${escapeHtml(truckLabel)}</span><br/>
            <span style="color:#475569;">Último registro: <strong>${escapeHtml(endTimeStr)}</strong> · ${endPt.velocidad} km/h</span>
          </div>`
        )
        .addTo(layer);
    } else {
      startMarkerRef.current = null;
      endMarkerRef.current = null;
    }

    // Encuadrar prioritariamente al recorrido GPS real; solo usar entregas si no hay GPS
    const boundsPoints: [number, number][] =
      latLngs.length > 1
        ? latLngs
        : entregas
            .filter((e) => e.lat !== null && e.lng !== null)
            .map((e) => [e.lat!, e.lng!] as [number, number]);

    if (boundsPoints.length > 1) {
      map.fitBounds(L.latLngBounds(boundsPoints), { padding: [48, 48], maxZoom: 15 });
    } else if (boundsPoints.length === 1) {
      map.setView(boundsPoints[0], 14);
    } else {
      map.setView(RD_CENTER, RD_DEFAULT_ZOOM);
    }
  }, [hasGpsTrack, puntos, inicio, fin, truckLabel, entregas]);

  // 3. Dibujar paradas GPS (>= 2 min)
  useEffect(() => {
    const layer = stopsLayerRef.current;
    if (!layer) return;
    layer.clearLayers();
    if (!showStops) return;

    const significantStops = paradas.filter((p) => p.duracionSegundos >= 120 || !p.duracionSegundos);
    significantStops.forEach((stop, idx) => {
      L.marker([stop.lat, stop.lng], {
        icon: createPinIcon('#d97706', 'P', 20, '#ffffff'),
        zIndexOffset: 200,
      })
        .bindTooltip(`Parada #${idx + 1} · ${stop.duracion || 'Detenido'}`, {
          direction: 'top',
          offset: [0, -10],
        })
        .bindPopup(
          `<div style="font-family:system-ui,sans-serif;font-size:12px;min-width:170px;">
            <strong style="color:#b45309;">Parada GPS #${idx + 1}</strong><br/>
            <span>Inicio: <strong>${escapeHtml(formatRawRdTime(stop.inicio))}</strong></span><br/>
            ${stop.fin ? `<span>Salida: <strong>${escapeHtml(formatRawRdTime(stop.fin))}</strong></span><br/>` : ''}
            <span>Duración: <strong>${escapeHtml(stop.duracion || '—')}</strong></span>
          </div>`
        )
        .addTo(layer);
    });
  }, [paradas, showStops]);

  // 4. Dibujar entregas / conduces del día
  useEffect(() => {
    const layer = deliveriesLayerRef.current;
    if (!layer) return;
    layer.clearLayers();
    if (!showDeliveries) return;

    entregas.forEach((item) => {
      if (item.lat === null || item.lng === null) return;

      const bg =
        item.estado === 'Entregado'
          ? '#16a34a'
          : item.estado === 'Devuelto'
          ? '#dc2626'
          : '#f59e0b';
      const label = item.estado === 'Entregado' ? String(item.orderNumber) : item.estado === 'Devuelto' ? '!' : '•';

      const sourceNote =
        item.coordSource === 'gps_hora'
          ? '<div style="margin-top:4px;font-size:10px;color:#64748b;">Ubicación estimada por GPS a la hora de entrega</div>'
          : '';

      const marker = L.marker([item.lat, item.lng], {
        icon: createPinIcon(bg, label, 26, '#ffffff'),
        zIndexOffset: item.estado === 'Entregado' ? 600 : 500,
      })
        .bindTooltip(
          `${item.estado === 'Entregado' ? `#${item.orderNumber} ` : ''}${item.razonSocial} (${item.bultos} bultos)`,
          { direction: 'top', offset: [0, -13] }
        )
        .bindPopup(
          `<div style="font-family:system-ui,sans-serif;font-size:12px;min-width:210px;">
            <div style="font-weight:700;color:#0A1F44;margin-bottom:4px;">${escapeHtml(item.razonSocial)}</div>
            <div style="display:flex;justify-content:space-between;gap:8px;margin-bottom:2px;">
              <span style="color:#64748b;">Estado:</span>
              <strong style="color:${bg};">${escapeHtml(item.estado)}</strong>
            </div>
            <div style="display:flex;justify-content:space-between;gap:8px;margin-bottom:2px;">
              <span style="color:#64748b;">Conduce:</span>
              <strong>${escapeHtml(item.numeroConduce)}</strong>
            </div>
            <div style="display:flex;justify-content:space-between;gap:8px;margin-bottom:2px;">
              <span style="color:#64748b;">Bultos:</span>
              <strong>${item.bultos}</strong>
            </div>
            <div style="display:flex;justify-content:space-between;gap:8px;margin-bottom:2px;">
              <span style="color:#64748b;">Lab / Ciudad:</span>
              <strong>${escapeHtml(item.laboratorio)} · ${escapeHtml(item.ciudad || '—')}</strong>
            </div>
            ${item.horaLabel ? `<div style="display:flex;justify-content:space-between;gap:8px;"><span style="color:#64748b;">Hora:</span><strong>${escapeHtml(item.horaLabel)}</strong></div>` : ''}
            ${item.nota ? `<div style="margin-top:4px;font-size:11px;color:#b91c1c;">Nota: ${escapeHtml(item.nota)}</div>` : ''}
            ${sourceNote}
          </div>`
        );

      if (item.estado === 'Entregado') {
        marker.on('click', () => {
          triggerDeliveryDropAnimation({
            lat: item.lat!,
            lng: item.lng!,
            farmacia: item.razonSocial,
            bultos: item.bultos,
            orderNumber: item.orderNumber,
          });
        });
      }

      marker.addTo(layer);
    });
  }, [entregas, showDeliveries, triggerDeliveryDropAnimation]);

  // 5. Reproducción animada del trayecto con pausa de ~1.1s y animación de bulto en cada entrega
  useEffect(() => {
    if (!isPlaying || playbackPoints.length <= 1) return;

    const deliveryAtCurrent = deliveryEventsByIndex.get(playIndex);
    if (deliveryAtCurrent) {
      triggerDeliveryDropAnimation(deliveryAtCurrent);
    }

    if (playIndex >= playbackPoints.length - 1) {
      const endTimer = window.setTimeout(() => {
        setIsPlaying(false);
      }, deliveryAtCurrent ? 1150 : 120);
      return () => window.clearTimeout(endTimer);
    }

    const delayMs = deliveryAtCurrent ? 1150 : 75;
    const stepTimer = window.setTimeout(() => {
      setPlayIndex((prev) => Math.min(prev + 1, playbackPoints.length - 1));
    }, delayMs);

    return () => window.clearTimeout(stepTimer);
  }, [isPlaying, playIndex, playbackPoints.length, deliveryEventsByIndex, triggerDeliveryDropAnimation]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || playbackPoints.length === 0) return;

    const clampedIdx = Math.min(playIndex, playbackPoints.length - 1);
    const pt = playbackPoints[clampedIdx];
    if (!pt) return;

    // Actualizar línea del recorrido: completa antes de reproducir, progresiva mientras recorre
    const showFull = !isProgressiveRoute || clampedIdx >= playbackPoints.length - 1;
    const visibleCoords = showFull
      ? allRouteLatLngs
      : allRouteLatLngs.slice(startMovingIndex, Math.max(startMovingIndex + 1, clampedIdx + 1));

    progressHaloLineRef.current?.setLatLngs(visibleCoords);
    progressMainLineRef.current?.setLatLngs(visibleCoords);

    // Mostrar flechas de ruta completa y pin FIN solo cuando está el recorrido completo o al llegar al final
    const arrowsLayer = fullArrowsLayerRef.current;
    if (arrowsLayer) {
      if (showFull && !map.hasLayer(arrowsLayer)) {
        arrowsLayer.addTo(map);
      } else if (!showFull && map.hasLayer(arrowsLayer)) {
        map.removeLayer(arrowsLayer);
      }
    }
    if (endMarkerRef.current) {
      endMarkerRef.current.setOpacity(showFull ? 1 : 0);
    }

    if (!playbackMarkerRef.current) {
      playbackMarkerRef.current = L.marker([pt.lat, pt.lng], {
        icon: createPlaybackIcon(pt.rumbo || 0),
        zIndexOffset: 900,
      }).addTo(map);
    } else {
      playbackMarkerRef.current.setLatLng([pt.lat, pt.lng]);
      playbackMarkerRef.current.setIcon(createPlaybackIcon(pt.rumbo || 0));
    }

    if (isPlaying) {
      map.panTo([pt.lat, pt.lng], { animate: true, duration: 0.2 });
    }
  }, [playIndex, playbackPoints, allRouteLatLngs, startMovingIndex, isProgressiveRoute, isPlaying]);

  // 6. Volar a un punto seleccionado desde el panel lateral
  useEffect(() => {
    if (!focusPoint || !mapRef.current) return;
    mapRef.current.flyTo([focusPoint.lat, focusPoint.lng], 16, { duration: 0.85 });
  }, [focusPoint]);

  const handleFitRoute = () => {
    const map = mapRef.current;
    if (!map) return;
    const pts: [number, number][] = hasGpsTrack
      ? puntos.map((p) => [p.lat, p.lng])
      : entregas
          .filter((e) => e.lat !== null && e.lng !== null)
          .map((e) => [e.lat!, e.lng!] as [number, number]);
    if (pts.length > 1) {
      map.fitBounds(L.latLngBounds(pts), { padding: [48, 48], maxZoom: 15 });
    } else if (pts.length === 1) {
      map.setView(pts[0], 14);
    } else {
      map.setView(RD_CENTER, RD_DEFAULT_ZOOM);
    }
  };

  const handleFocusEndpoint = (kind: 'inicio' | 'fin') => {
    const map = mapRef.current;
    const marker = kind === 'inicio' ? startMarkerRef.current : endMarkerRef.current;
    if (!map || !marker) return;
    const ll = marker.getLatLng();
    map.flyTo(ll, 15, { duration: 0.85 });
    setTimeout(() => marker.openPopup(), 800);
  };

  const toggleFullscreen = () => {
    if (!wrapperRef.current) return;
    if (!document.fullscreenElement) {
      wrapperRef.current.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  };

  const activePoint =
    playbackPoints.length > 0 ? playbackPoints[Math.min(playIndex, playbackPoints.length - 1)] : null;

  return (
    <Card
      ref={wrapperRef}
      className="border border-slate-200/90 dark:border-slate-800 shadow-sm overflow-hidden relative bg-white dark:bg-slate-900 rounded-xl flex flex-col lg:h-full lg:min-h-0"
    >
      {/* Barra superior */}
      <div className="px-3 py-1.5 bg-royal-blue text-white flex flex-wrap items-center justify-between gap-2 text-xs border-b border-white/10 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <Route className="h-4 w-4 text-royal-yellow shrink-0" />
          <span className="font-semibold tracking-tight truncate">
            Recorrido: {truckLabel || 'Selecciona una unidad'}
          </span>
          {!isLoading && hasGpsTrack && (
            <span className="hidden sm:inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/20 text-emerald-200 border border-emerald-400/30 shrink-0">
              GPS real
            </span>
          )}
          {!isLoading && !hasGpsTrack && (
            <span className="hidden sm:inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-400/20 text-amber-200 border border-amber-300/40 shrink-0">
              Sin recorrido GPS
            </span>
          )}
          {isLoading && (
            <Loader2 className="h-3.5 w-3.5 animate-spin text-royal-yellow shrink-0" />
          )}
        </div>

        <div className="flex items-center gap-1.5 ml-auto">
          {hasGpsTrack && (
            <>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => handleFocusEndpoint('inicio')}
                className="h-7 px-2 text-[11px] bg-emerald-600/90 text-white border-emerald-400/60 hover:bg-emerald-500 hover:text-white font-semibold"
                title="Ir al punto de inicio del recorrido"
              >
                <span className="w-2 h-2 rounded-full bg-emerald-200 mr-1" />
                Inicio
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => handleFocusEndpoint('fin')}
                className="h-7 px-2 text-[11px] bg-white/15 text-white border-royal-yellow/70 hover:bg-white/25 hover:text-white font-semibold"
                title="Ir al punto final del recorrido"
              >
                <span className="w-2 h-2 rounded-full bg-royal-yellow mr-1" />
                Fin
              </Button>
            </>
          )}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setShowDeliveries((v) => !v)}
            className={`h-7 px-2 text-[11px] border-white/20 font-medium ${
              showDeliveries
                ? 'bg-emerald-500/90 text-white hover:bg-emerald-500 border-emerald-400'
                : 'bg-white/10 text-white/80 hover:bg-white/20 hover:text-white'
            }`}
          >
            <PackageCheck className="h-3.5 w-3.5 mr-1" />
            Entregas
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setShowStops((v) => !v)}
            className={`h-7 px-2 text-[11px] border-white/20 font-medium ${
              showStops
                ? 'bg-amber-500/90 text-white hover:bg-amber-500 border-amber-400'
                : 'bg-white/10 text-white/80 hover:bg-white/20 hover:text-white'
            }`}
          >
            <MapPin className="h-3.5 w-3.5 mr-1" />
            Paradas
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleFitRoute}
            className="h-7 px-2 text-[11px] bg-white/10 text-white border-white/20 hover:bg-white/20 hover:text-white font-medium"
          >
            <LocateFixed className="h-3.5 w-3.5 mr-1 text-royal-yellow" />
            Centrar
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={toggleFullscreen}
            className="h-7 px-2 bg-white/10 text-white border-white/20 hover:bg-white/20 hover:text-white"
            title={isFullscreen ? 'Salir de pantalla completa' : 'Pantalla completa'}
          >
            {isFullscreen ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
          </Button>
        </div>
      </div>

      {/* Contenedor Leaflet */}
      <div className="relative flex-1 min-h-0 flex flex-col">
        <div
          ref={mapContainerRef}
          className={`w-full z-0 ${
            isFullscreen ? 'h-[calc(100vh-40px)]' : 'h-[56vh] min-h-[360px] lg:h-auto lg:min-h-0 lg:flex-1'
          }`}
        />

        {/* Overlay informativo cuando la unidad no tiene señal / recorrido GPS ese día */}
        {!isLoading && !hasGpsTrack && (
          <div className="absolute top-3 left-1/2 -translate-x-1/2 z-[440] pointer-events-none">
            <div className="bg-amber-50/95 dark:bg-amber-950/90 border border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200 rounded-full px-3.5 py-1.5 shadow-md text-[11px] font-semibold whitespace-nowrap">
              Esta unidad no reportó recorrido GPS en NSWOX para esta fecha
            </div>
          </div>
        )}

        {/* Overlay si está cargando el historial */}
        {isLoading && (
          <div className="absolute inset-0 z-[450] bg-white/60 dark:bg-slate-900/60 backdrop-blur-[1px] flex items-center justify-center pointer-events-none">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-4 py-2.5 shadow-md flex items-center gap-2 text-xs font-semibold text-royal-blue dark:text-white">
              <Loader2 className="h-4 w-4 animate-spin" />
              Cargando recorrido GPS del día...
            </div>
          </div>
        )}

        {/* Reproductor interactivo de ruta */}
        {playbackPoints.length > 1 && (
          <div className="px-3 py-1.5 bg-slate-50/95 dark:bg-slate-900/95 border-t border-slate-200/80 dark:border-slate-800 flex items-center gap-2.5 text-xs shrink-0">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                if (isPlaying) {
                  setIsPlaying(false);
                  return;
                }
                // Si todavía no inició reproducción o ya llegó al final, empezar desde INICIO e ir pintando la línea
                if (!isProgressiveRoute || playIndex >= playbackPoints.length - 1) {
                  setIsProgressiveRoute(true);
                  setPlayIndex(startMovingIndex);
                }
                setIsPlaying(true);
              }}
              className="h-7 px-2.5 text-[11px] font-semibold bg-royal-blue text-white border-royal-blue hover:bg-royal-blue/90 hover:text-white shrink-0"
            >
              {isPlaying ? (
                <>
                  <Pause className="h-3 w-3 mr-1" /> Pausar
                </>
              ) : (
                <>
                  <Play className="h-3 w-3 mr-1" /> Reproducir
                </>
              )}
            </Button>

            {isProgressiveRoute && playIndex < playbackPoints.length - 1 && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  setIsPlaying(false);
                  setIsProgressiveRoute(false);
                  setPlayIndex(playbackPoints.length - 1);
                }}
                className="h-7 px-2 text-[11px] font-medium shrink-0"
                title="Mostrar el recorrido completo de nuevo"
              >
                Completo
              </Button>
            )}

            <input
              type="range"
              min={startMovingIndex}
              max={playbackPoints.length - 1}
              value={Math.max(startMovingIndex, Math.min(playIndex, playbackPoints.length - 1))}
              onChange={(e) => {
                setIsPlaying(false);
                setIsProgressiveRoute(true);
                setPlayIndex(Number(e.target.value));
              }}
              className="flex-1 accent-royal-blue cursor-pointer h-1.5"
              aria-label="Línea de tiempo del recorrido"
            />

            {activePoint && (
              <div className="flex items-center gap-2 text-[11px] font-medium text-slate-600 dark:text-slate-300 shrink-0">
                {activePoint.tiempo ? (
                  <>
                    <span className="inline-flex items-center gap-1">
                      <Clock className="h-3 w-3 text-royal-blue" />
                      <strong>{formatRawRdTime(activePoint.tiempo)}</strong>
                    </span>
                    <span className="hidden sm:inline-flex items-center gap-1 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-full px-2 py-0.5">
                      <Gauge className="h-3 w-3 text-emerald-600" />
                      <strong>{activePoint.velocidad} km/h</strong>
                    </span>
                  </>
                ) : (
                  <span className="text-[10px] font-semibold text-sky-700 dark:text-sky-300">
                    {Math.round(((playIndex + 1) / playbackPoints.length) * 100)}% ruta
                  </span>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </Card>
  );
};
