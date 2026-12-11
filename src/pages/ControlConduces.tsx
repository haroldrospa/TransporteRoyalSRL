import { useState, useMemo, useEffect, useRef } from 'react';
import { DateRange } from 'react-day-picker';
import Layout from '@/components/Layout';
import { useControlConduces } from '@/hooks/useControlConduces';
import { useAuth } from '@/contexts/AuthContext';
import { useVoiceAnnouncement } from '@/hooks/useVoiceAnnouncement';
import ControlConducesHeader, { AvailableLabItem } from '@/components/control-conduces/ControlConducesHeader';
import ControlConducesScanSection from '@/components/control-conduces/ControlConducesScanSection';
import ControlConducesDaysGrid from '@/components/control-conduces/ControlConducesDaysGrid';
import ControlConducesRelacionesGrid from '@/components/control-conduces/ControlConducesRelacionesGrid';
import { AvailableDateItem, toLocalYMD } from '@/components/control-conduces/ControlConducesDateFilter';
import { compareFechasSmart } from '@/utils/controlConducesDateSort';
import { Region } from '@/types/conduces';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { ArrowLeft, Calendar } from 'lucide-react';

const KNOWN_LAB_ORDER = [
  'LAM',
  'Fersuaz',
  'Taapharmaceutica',
  'Innovacion Quimica',
  'Krishpar Care Dominicana',
];

const normalizeFechaYMD = (fecha: unknown): string => {
  if (!fecha || typeof fecha !== 'string') return '';
  const trimmed = fecha.trim();
  if (!trimmed) return '';
  if (trimmed.includes('/')) {
    const parts = trimmed.split('/');
    if (parts.length === 3) {
      const [day, month, year] = parts;
      return `${year.trim()}-${month.trim().padStart(2, '0')}-${day.trim().padStart(2, '0')}`;
    }
  }
  return trimmed.split('T')[0];
};

const ControlConduces = () => {
  const { user } = useAuth();
  const [scanValue, setScanValue] = useState('');
  const [regionActual, setRegionActual] = useState<Region | string>('Norte');
  const [laboratorioActual, setLaboratorioActual] = useState<string>('Todos');
  const [dateRange, setDateRange] = useState<DateRange | undefined>(undefined);
  const [selectedFecha, setSelectedFecha] = useState<string | null>(null);
  const { voiceEnabled, voiceSpeed, toggleVoice, updateVoiceSpeed, announceConduce } = useVoiceAnnouncement();
  const lastAnnouncedRef = useRef<string | null>(null);

  const {
    relacionesPorFecha,
    loading,
    refreshing,
    isProcessing,
    handleScanConduce,
    refreshData,
    scanResult
  } = useControlConduces(user);

  // Anunciar por voz cuando hay un nuevo resultado exitoso
  useEffect(() => {
    if (scanResult && !scanResult.error && scanResult.fechaCarga && scanResult.relacionNombre) {
      const resultKey = `${scanResult.conduceNumber}-${scanResult.fechaCarga}-${scanResult.relacionNombre}`;
      if (lastAnnouncedRef.current !== resultKey) {
        lastAnnouncedRef.current = resultKey;
        announceConduce(scanResult.fechaCarga, scanResult.relacionNombre);
      }
    }
  }, [scanResult, announceConduce]);

  // Filter relaciones by region
  const regionRelacionesPorFecha = useMemo(() => {
    const filtered: typeof relacionesPorFecha = {};

    Object.entries(relacionesPorFecha || {}).forEach(([fecha, relaciones]) => {
      if (!Array.isArray(relaciones)) return;
      const filteredRelaciones = (!regionActual || regionActual === 'Todas')
        ? relaciones
        : relaciones.filter(rel => rel?.region === regionActual);

      if (filteredRelaciones.length > 0) {
        filtered[fecha] = filteredRelaciones;
      }
    });

    return filtered;
  }, [relacionesPorFecha, regionActual]);

  // Available laboratories and relation counts within the selected region
  const availableLabs = useMemo<AvailableLabItem[]>(() => {
    const counts = new Map<string, number>();
    KNOWN_LAB_ORDER.forEach((lab) => counts.set(lab, 0));

    Object.values(regionRelacionesPorFecha).forEach((relaciones) => {
      if (!Array.isArray(relaciones)) return;
      relaciones.forEach((rel) => {
        const lab = rel?.laboratorio || 'Sin laboratorio';
        counts.set(lab, (counts.get(lab) || 0) + 1);
      });
    });

    const knownItems: AvailableLabItem[] = KNOWN_LAB_ORDER.map((lab) => ({
      laboratorio: lab,
      count: counts.get(lab) || 0,
    }));

    const extraItems: AvailableLabItem[] = Array.from(counts.entries())
      .filter(([lab, count]) => !KNOWN_LAB_ORDER.includes(lab) && count > 0)
      .sort((a, b) => b[1] - a[1])
      .map(([laboratorio, count]) => ({ laboratorio, count }));

    return [...knownItems, ...extraItems];
  }, [regionRelacionesPorFecha]);

  // Filter relaciones by selected laboratory
  const regionLabRelacionesPorFecha = useMemo(() => {
    if (!laboratorioActual || laboratorioActual === 'Todos') {
      return regionRelacionesPorFecha;
    }

    const filtered: typeof regionRelacionesPorFecha = {};
    Object.entries(regionRelacionesPorFecha).forEach(([fecha, relaciones]) => {
      const matching = relaciones.filter(
        (rel) => (rel?.laboratorio || 'Sin laboratorio') === laboratorioActual
      );
      if (matching.length > 0) {
        filtered[fecha] = matching;
      }
    });
    return filtered;
  }, [regionRelacionesPorFecha, laboratorioActual]);

  // Unique available dates for the selected region & laboratory (smart sorted)
  const availableDates = useMemo<AvailableDateItem[]>(() => {
    const byDate = new Map<string, number>();
    Object.entries(regionLabRelacionesPorFecha).forEach(([fecha, relaciones]) => {
      const normalized = normalizeFechaYMD(fecha);
      if (!normalized) return;
      byDate.set(normalized, (byDate.get(normalized) || 0) + relaciones.length);
    });
    return Array.from(byDate.entries())
      .map(([fecha, count]) => ({ fecha, count }))
      .sort((a, b) => compareFechasSmart(a.fecha, b.fecha));
  }, [regionLabRelacionesPorFecha]);

  // Filter relaciones by date or date range
  const filteredRelacionesPorFecha = useMemo(() => {
    if (!dateRange?.from) return regionLabRelacionesPorFecha;

    const fromYMD = toLocalYMD(dateRange.from);
    if (!fromYMD) return regionLabRelacionesPorFecha;
    const toYMD = (dateRange.to ? toLocalYMD(dateRange.to) : '') || fromYMD;
    const startYMD = fromYMD <= toYMD ? fromYMD : toYMD;
    const endYMD = fromYMD <= toYMD ? toYMD : fromYMD;

    const filtered: typeof regionLabRelacionesPorFecha = {};
    Object.entries(regionLabRelacionesPorFecha).forEach(([fecha, relaciones]) => {
      const fechaYMD = normalizeFechaYMD(fecha);
      if (fechaYMD && fechaYMD >= startYMD && fechaYMD <= endYMD) {
        filtered[fecha] = relaciones;
      }
    });

    return filtered;
  }, [regionLabRelacionesPorFecha, dateRange]);

  const handleDateRangeChange = (nextRange: DateRange | undefined) => {
    setDateRange(nextRange);
    setSelectedFecha(null);
  };

  const selectedDayRelacionesMap = useMemo(() => {
    if (!selectedFecha) return {};
    const list = filteredRelacionesPorFecha[selectedFecha] || [];
    if (list.length === 0) return {};
    return { [selectedFecha]: list };
  }, [selectedFecha, filteredRelacionesPorFecha]);

  const selectedDaySummary = useMemo(() => {
    if (!selectedFecha) return null;
    const list = filteredRelacionesPorFecha[selectedFecha] || [];
    let total = 0;
    let recibidos = 0;
    let pendientes = 0;
    list.forEach((r) => {
      total += r.totalConduces || 0;
      recibidos += r.conducesRecibidosNave || 0;
      pendientes += r.conducesPendientesNave || 0;
    });
    const parsed = new Date(selectedFecha + 'T00:00:00');
    const formatted = !isNaN(parsed.getTime())
      ? parsed.toLocaleDateString('es-DO', {
          weekday: 'long',
          day: 'numeric',
          month: 'long',
          year: 'numeric',
        })
      : selectedFecha;
    return {
      formatted,
      relacionesCount: list.length,
      total,
      recibidos,
      pendientes,
    };
  }, [selectedFecha, filteredRelacionesPorFecha]);

  const handleScan = async () => {
    if (!scanValue.trim()) return;
    await handleScanConduce(scanValue.trim());
    setScanValue('');
  };

  return (
    <Layout>
      <div className="max-w-7xl mx-auto space-y-6 animate-fade-in pb-8">
        <ControlConducesHeader
          isRefreshing={loading || refreshing}
          onRefresh={() => refreshData(true)}
          regionActual={regionActual}
          onRegionChange={setRegionActual}
          laboratorioActual={laboratorioActual}
          onLaboratorioChange={setLaboratorioActual}
          availableLabs={availableLabs}
          voiceEnabled={voiceEnabled}
          voiceSpeed={voiceSpeed}
          onToggleVoice={toggleVoice}
          onVoiceSpeedChange={updateVoiceSpeed}
          dateRange={dateRange}
          onDateRangeChange={handleDateRangeChange}
          availableDates={availableDates}
        />

        {!selectedFecha ? (
          <ControlConducesDaysGrid
            relacionesPorFecha={filteredRelacionesPorFecha}
            loading={loading}
            hasDateFilter={Boolean(dateRange?.from)}
            onClearDateFilter={() => handleDateRangeChange(undefined)}
            onSelectDay={(fecha) => setSelectedFecha(fecha)}
          />
        ) : (
          <div className="space-y-6">
            {/* Selected Day Navigation & Summary Bar */}
            <div className="px-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-3">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setSelectedFecha(null)}
                  className="gap-1.5 rounded-xl"
                >
                  <ArrowLeft className="h-4 w-4" />
                  Volver a los días
                </Button>
                <div className="flex items-center gap-2">
                  <Calendar className="h-5 w-5 text-primary shrink-0" />
                  <h2 className="text-xl font-bold text-primary capitalize">
                    {selectedDaySummary?.formatted}
                  </h2>
                </div>
              </div>

              {selectedDaySummary && (
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="outline">
                    {selectedDaySummary.relacionesCount}{' '}
                    {selectedDaySummary.relacionesCount === 1 ? 'relación' : 'relaciones'}
                  </Badge>
                  <Badge variant="secondary">
                    Total: {selectedDaySummary.total}
                  </Badge>
                  <Badge className="bg-green-100 text-green-700 hover:bg-green-100">
                    Recibidos: {selectedDaySummary.recibidos}
                  </Badge>
                  <Badge className="bg-orange-100 text-orange-700 hover:bg-orange-100">
                    Pendientes: {selectedDaySummary.pendientes}
                  </Badge>
                </div>
              )}
            </div>

            <ControlConducesScanSection
              scanValue={scanValue}
              setScanValue={setScanValue}
              onScan={handleScan}
              isProcessing={isProcessing}
              scanResult={scanResult}
            />

            {Object.keys(selectedDayRelacionesMap).length === 0 && !loading ? (
              <div className="px-4">
                <div className="rounded-xl border bg-card p-10 text-center space-y-3">
                  <p className="text-base font-medium text-muted-foreground">
                    No hay relaciones para este día en la zona seleccionada
                  </p>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setSelectedFecha(null)}
                    className="gap-1.5"
                  >
                    <ArrowLeft className="h-4 w-4" />
                    Volver a los días
                  </Button>
                </div>
              </div>
            ) : (
              <ControlConducesRelacionesGrid
                relacionesPorFecha={selectedDayRelacionesMap}
                loading={loading}
                onUpdate={() => refreshData(true)}
                hasDateFilter={true}
                onClearDateFilter={() => setSelectedFecha(null)}
                hideDateHeading={true}
              />
            )}
          </div>
        )}
      </div>
    </Layout>
  );
};

export default ControlConduces;
