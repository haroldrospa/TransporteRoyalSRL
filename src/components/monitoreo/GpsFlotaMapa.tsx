import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { LocateFixed, Maximize2, Minimize2, Compass } from 'lucide-react';
import {
  GpsCamion,
  GPS_STATUS_META,
  RD_CENTER,
  RD_DEFAULT_ZOOM,
  formatEsDoDateTime,
  hasValidCoords,
  escapeHtml,
} from './gpsTypes';

interface GpsFlotaMapaProps {
  camiones: GpsCamion[];
  selectedId: string | number | null;
  focusRequest: { id: string | number; seq: number } | null;
  onSelectTruck: (id: string | number) => void;
}

function createTruckDivIcon(camion: GpsCamion, isSelected: boolean): L.DivIcon {
  const meta = GPS_STATUS_META[camion.estado] || GPS_STATUS_META.offline;
  const heading = Number.isFinite(camion.rumbo) ? camion.rumbo : 0;
  const isMoving = camion.estado === 'online';
  const facingWest = heading > 180 && heading < 360;
  const borderColor = isSelected ? '#F5B942' : '#ffffff';
  const ringStyle = isSelected
    ? 'box-shadow: 0 0 0 4px rgba(10, 31, 68, 0.35), 0 4px 12px rgba(0,0,0,0.35);'
    : 'box-shadow: 0 2px 8px rgba(0,0,0,0.32);';

  const pulseHtml = isMoving
    ? `<span style="position:absolute;inset:1px;border-radius:9999px;background:${meta.color};opacity:0.35;" class="animate-ping"></span>`
    : '';

  // Indicador exterior de rumbo (flecha en el borde del círculo rotada según heading)
  const headingPointerHtml = `
    <div style="
      position:absolute;
      inset:0;
      transform:rotate(${heading}deg);
      transition:transform 0.35s ease;
      pointer-events:none;
    ">
      <div style="
        position:absolute;
        top:-3px;
        left:50%;
        transform:translateX(-50%);
        width:0;
        height:0;
        border-left:5px solid transparent;
        border-right:5px solid transparent;
        border-bottom:8px solid ${meta.color};
        filter:drop-shadow(0 -1px 0 #ffffff) drop-shadow(0 1px 1px rgba(0,0,0,0.25));
      "></div>
    </div>
  `;

  // SVG de camión de carga (vista lateral clara con furgón, cabina, parabrisas y ruedas)
  const html = `
    <div style="position:relative;width:44px;height:44px;display:flex;align-items:center;justify-content:center;cursor:pointer;">
      ${pulseHtml}
      ${headingPointerHtml}
      <div style="
        position:relative;
        width:36px;
        height:36px;
        border-radius:9999px;
        background:${meta.color};
        border:2.5px solid ${borderColor};
        display:flex;
        align-items:center;
        justify-content:center;
        ${ringStyle}
      ">
        <svg
          width="22"
          height="22"
          viewBox="0 0 24 24"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          style="transform:${facingWest ? 'scaleX(-1)' : 'none'};"
        >
          <!-- Furgón / caja del camión -->
          <rect x="2" y="6" width="12.5" height="9.2" rx="1.4" fill="#ffffff"/>
          <!-- Cabina delantera -->
          <path d="M14.8 8.4h3.5c.7 0 1.3.4 1.6 1l1.7 2.7c.2.4.4.8.4 1.3v1.8c0 .5-.4.9-.9.9h-6.3V8.4z" fill="#ffffff"/>
          <!-- Ventana de cabina -->
          <path d="M16.1 9.7h2l1.4 2.2h-3.4V9.7z" fill="${meta.color}"/>
          <!-- Chasis inferior -->
          <rect x="2.4" y="14.6" width="19.2" height="1.5" rx="0.5" fill="#ffffff"/>
          <!-- Rueda trasera -->
          <circle cx="7" cy="16.6" r="2.9" fill="${meta.color}"/>
          <circle cx="7" cy="16.6" r="2.05" fill="#ffffff"/>
          <circle cx="7" cy="16.6" r="0.85" fill="${meta.color}"/>
          <!-- Rueda delantera -->
          <circle cx="17.8" cy="16.6" r="2.9" fill="${meta.color}"/>
          <circle cx="17.8" cy="16.6" r="2.05" fill="#ffffff"/>
          <circle cx="17.8" cy="16.6" r="0.85" fill="${meta.color}"/>
        </svg>
      </div>
    </div>
  `;

  return L.divIcon({
    html,
    className: 'custom-leaflet-marker',
    iconSize: [44, 44],
    iconAnchor: [22, 22],
    tooltipAnchor: [0, -22],
    popupAnchor: [0, -24],
  });
}

function buildTooltipHtml(camion: GpsCamion): string {
  const meta = GPS_STATUS_META[camion.estado] || GPS_STATUS_META.offline;
  return `
    <div style="display:flex;align-items:center;gap:6px;font-weight:600;white-space:nowrap;">
      <span style="width:8px;height:8px;border-radius:9999px;background:${meta.color};display:inline-block;flex-shrink:0;"></span>
      <span>${escapeHtml(camion.nombre)}</span>
      <span style="color:#64748b;font-weight:700;">· ${camion.velocidad} km/h</span>
    </div>
  `;
}

function buildPopupHtml(camion: GpsCamion): string {
  const meta = GPS_STATUS_META[camion.estado] || GPS_STATUS_META.offline;
  const fechaStr = formatEsDoDateTime(camion.actualizado);
  const motorLabel =
    camion.motor === true ? 'Encendido' : camion.motor === false ? 'Apagado' : 'Sin dato';
  const mapsUrl =
    camion.lat !== null && camion.lng !== null
      ? `https://www.google.com/maps/search/?api=1&query=${camion.lat},${camion.lng}`
      : null;

  return `
    <div style="min-width:240px;max-width:290px;font-family:Inter,system-ui,sans-serif;">
      <div style="background:#0A1F44;color:#ffffff;margin:-6px -6px 10px -6px;padding:10px 12px;border-radius:6px 6px 0 0;">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
          <strong style="font-size:13px;color:#F5B942;line-height:1.25;">${escapeHtml(camion.nombre)}</strong>
          <span style="font-size:10px;font-weight:700;padding:2px 8px;border-radius:9999px;background:${meta.color};color:#ffffff;white-space:nowrap;">
            ${escapeHtml(meta.label)}
          </span>
        </div>
      </div>

      <div style="font-size:12px;color:#334155;display:flex;flex-direction:column;gap:6px;">
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;">
          <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:6px;padding:6px 8px;">
            <div style="font-size:10px;color:#64748b;font-weight:600;text-transform:uppercase;">Velocidad</div>
            <div style="font-size:13px;font-weight:700;color:#0f172a;">${camion.velocidad} km/h</div>
          </div>
          <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:6px;padding:6px 8px;">
            <div style="font-size:10px;color:#64748b;font-weight:600;text-transform:uppercase;">Motor</div>
            <div style="font-size:12px;font-weight:700;color:#0f172a;">${escapeHtml(motorLabel)}</div>
          </div>
        </div>

        <div style="display:flex;justify-content:space-between;gap:8px;border-bottom:1px solid #f1f5f9;padding-bottom:4px;">
          <span style="color:#64748b;">Chofer:</span>
          <strong style="color:#0f172a;text-align:right;">${escapeHtml(camion.chofer || 'No asignado')}</strong>
        </div>

        <div style="display:flex;justify-content:space-between;gap:8px;border-bottom:1px solid #f1f5f9;padding-bottom:4px;">
          <span style="color:#64748b;">Tiempo detenido:</span>
          <strong style="color:#0f172a;text-align:right;">${escapeHtml(camion.detenido || '—')}</strong>
        </div>

        <div style="border-bottom:1px solid #f1f5f9;padding-bottom:5px;">
          <div style="color:#64748b;font-size:11px;margin-bottom:2px;">Dirección:</div>
          <div style="color:#0f172a;font-weight:500;font-size:11.5px;line-height:1.35;">
            ${escapeHtml(camion.direccion || 'Sin dirección disponible')}
          </div>
        </div>

        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding-top:2px;">
          <span style="font-size:11px;color:#64748b;">🕒 ${escapeHtml(fechaStr)}</span>
          ${
            mapsUrl
              ? `<a href="${mapsUrl}" target="_blank" rel="noopener noreferrer" style="font-size:11px;font-weight:700;color:#0A1F44;text-decoration:none;">Maps ↗</a>`
              : ''
          }
        </div>
      </div>
    </div>
  `;
}

export const GpsFlotaMapa: React.FC<GpsFlotaMapaProps> = ({
  camiones,
  selectedId,
  focusRequest,
  onSelectTruck,
}) => {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markersRef = useRef<Map<string, L.Marker>>(new Map());
  const onSelectRef = useRef(onSelectTruck);
  onSelectRef.current = onSelectTruck;

  const [isFullscreen, setIsFullscreen] = useState(false);

  // 1. Inicializar mapa Leaflet con OpenStreetMap (sin API keys) centrado en RD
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

    mapRef.current = map;

    const handleFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
      setTimeout(() => map.invalidateSize(), 120);
    };
    document.addEventListener('fullscreenchange', handleFsChange);

    // Asegurar tamaño correcto tras layout responsive y cambios de tamaño del contenedor
    const resizeTimer = setTimeout(() => map.invalidateSize(), 200);
    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined' && mapContainerRef.current) {
      resizeObserver = new ResizeObserver(() => {
        map.invalidateSize();
      });
      resizeObserver.observe(mapContainerRef.current);
    }

    return () => {
      clearTimeout(resizeTimer);
      resizeObserver?.disconnect();
      document.removeEventListener('fullscreenchange', handleFsChange);
      markersRef.current.clear();
      try {
        map.remove();
      } catch {
        // Safe cleanup
      }
      mapRef.current = null;
      if (mapContainerRef.current && (mapContainerRef.current as any)._leaflet_id) {
        delete (mapContainerRef.current as any)._leaflet_id;
      }
    };
  }, []);

  // 2. Sincronizar marcadores sin reiniciar la vista ni cerrar popups en cada refresco de 15s
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const existing = markersRef.current;
    const activeKeys = new Set<string>();

    for (const camion of camiones) {
      if (!hasValidCoords(camion)) continue;
      const key = String(camion.id);
      activeKeys.add(key);

      const isSelected = selectedId !== null && String(selectedId) === key;
      const icon = createTruckDivIcon(camion, isSelected);
      const tooltipHtml = buildTooltipHtml(camion);
      const popupHtml = buildPopupHtml(camion);

      const currentMarker = existing.get(key);
      if (currentMarker) {
        currentMarker.setLatLng([camion.lat, camion.lng]);
        currentMarker.setIcon(icon);
        currentMarker.setZIndexOffset(isSelected ? 1000 : camion.estado === 'online' ? 500 : 100);
        currentMarker.setTooltipContent(tooltipHtml);
        currentMarker.setPopupContent(popupHtml);
      } else {
        const marker = L.marker([camion.lat, camion.lng], {
          icon,
          zIndexOffset: isSelected ? 1000 : camion.estado === 'online' ? 500 : 100,
        });

        marker.bindTooltip(tooltipHtml, {
          direction: 'top',
          offset: [0, -14],
          opacity: 0.96,
        });
        marker.bindPopup(popupHtml, {
          maxWidth: 310,
          closeButton: true,
        });
        marker.on('click', () => {
          onSelectRef.current(camion.id);
        });

        marker.addTo(map);
        existing.set(key, marker);
      }
    }

    // Remover marcadores que ya no estén visibles (por filtro o búsqueda)
    existing.forEach((marker, key) => {
      if (!activeKeys.has(key)) {
        marker.remove();
        existing.delete(key);
      }
    });
  }, [camiones, selectedId]);

  // 3. Volar (flyTo) al camión seleccionado desde la lista y abrir su popup
  useEffect(() => {
    if (!focusRequest || !mapRef.current) return;
    const map = mapRef.current;
    const key = String(focusRequest.id);
    const marker = markersRef.current.get(key);

    if (marker) {
      const latLng = marker.getLatLng();
      map.flyTo(latLng, 15, { duration: 1.0 });
      const openTimer = setTimeout(() => {
        if (mapRef.current && markersRef.current.get(key)) {
          marker.openPopup();
        }
      }, 950);
      return () => clearTimeout(openTimer);
    }
  }, [focusRequest]);

  const handleFitFleet = () => {
    const map = mapRef.current;
    if (!map) return;
    const validPoints = camiones.filter(hasValidCoords).map((c) => [c.lat, c.lng] as [number, number]);
    if (validPoints.length > 0) {
      map.fitBounds(L.latLngBounds(validPoints), { padding: [45, 45], maxZoom: 13 });
    } else {
      map.setView(RD_CENTER, RD_DEFAULT_ZOOM);
    }
  };

  const handleResetRD = () => {
    mapRef.current?.flyTo(RD_CENTER, RD_DEFAULT_ZOOM, { duration: 0.8 });
  };

  const toggleFullscreen = () => {
    if (!wrapperRef.current) return;
    if (!document.fullscreenElement) {
      wrapperRef.current.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  };

  return (
    <Card
      ref={wrapperRef}
      className="border border-slate-200/90 dark:border-slate-800 shadow-sm overflow-hidden relative bg-white dark:bg-slate-900 rounded-xl flex flex-col lg:h-full lg:min-h-0"
    >
      {/* Barra superior del mapa con identidad Transporte Royal */}
      <div className="px-3 py-1.5 bg-royal-blue text-white flex flex-wrap items-center justify-between gap-2 text-xs border-b border-white/10 shrink-0">
        <div className="flex items-center gap-2">
          <Compass className="h-4 w-4 text-royal-yellow shrink-0" />
          <span className="font-semibold tracking-tight">Mapa Satelital GPS</span>
          <span className="text-[11px] text-white/70 hidden sm:inline">· OpenStreetMap</span>
        </div>

        <div className="flex items-center gap-1.5 ml-auto">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleFitFleet}
            className="h-7 px-2.5 text-[11px] bg-white/10 text-white border-white/20 hover:bg-white/20 hover:text-white font-medium"
          >
            <LocateFixed className="h-3.5 w-3.5 mr-1 text-royal-yellow" />
            Ver flota
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleResetRD}
            className="h-7 px-2.5 text-[11px] bg-white/10 text-white border-white/20 hover:bg-white/20 hover:text-white font-medium"
          >
            RD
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
      <div
        ref={mapContainerRef}
        className={`w-full z-0 ${
          isFullscreen ? 'h-[calc(100vh-40px)]' : 'h-[58vh] min-h-[380px] lg:h-auto lg:min-h-0 lg:flex-1'
        }`}
      />
    </Card>
  );
};
