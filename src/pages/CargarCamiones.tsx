
import { useState, useEffect, useMemo } from 'react';
import Layout from '@/components/Layout';
import CargarCamionesHeader from '@/components/cargar-camiones/CargarCamionesHeader';
import CargarCamionesContent from '@/components/cargar-camiones/CargarCamionesContent';
import OfflineIndicator from '@/components/cargar-camiones/OfflineIndicator';
import { useFastCargarCamiones } from '@/hooks/useFastCargarCamiones';
import { useAuth } from '@/contexts/AuthContext';
import { waitForPendingSaves } from '@/services/cargarCamiones/fastCargarCamionesService';
import { Region } from '@/types/conduces';
import { useBeforeUnload } from '@/hooks/useBeforeUnload';
import LabBultosStats from '@/components/cargar-camiones/LabBultosStats';
import CargarCamionesLoadingScreen from '@/components/cargar-camiones/CargarCamionesLoadingScreen';
import IncompleteRelacionDialog from '@/components/cargar-camiones/IncompleteRelacionDialog';
import type { LastRelacionNotice } from '@/components/cargar-camiones/RelacionSelector';
import { markRelacionIncompleta } from '@/services/conduces/relationOperations';
import { getTrucksByRegion } from '@/utils/trucksByRegion';
import { toast } from '@/hooks/use-toast';

const RELACION_PROGRESS_KEY = 'cargar_camiones_relacion_progress_v1';

const getTodayKey = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
};

const loadRelacionProgress = (): Record<string, string[]> => {
  try {
    const raw = sessionStorage.getItem(RELACION_PROGRESS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (parsed?.date === getTodayKey() && parsed?.map && typeof parsed.map === 'object') {
      return parsed.map;
    }
  } catch {
    // ignore storage errors
  }
  return {};
};

const CargarCamiones = () => {
  const { user } = useAuth();
  const [selectedLaboratorio, setSelectedLaboratorio] = useState<string>('');
  const [selectedRelacion, setSelectedRelacion] = useState<string>('');
  const [relacionCantidad, setRelacionCantidad] = useState<string>('');
  const [relacionScannedConduces, setRelacionScannedConduces] = useState<Record<string, string[]>>(
    () => loadRelacionProgress()
  );
  const [showIncompleteDialog, setShowIncompleteDialog] = useState(false);
  const [lastRelacionNotice, setLastRelacionNotice] = useState<LastRelacionNotice | null>(null);
  const [currentScanValue, setCurrentScanValue] = useState('');
  const [currentScanType, setCurrentScanType] = useState<'conduce' | 'bulto'>('conduce');
  const [regionActual, setRegionActual] = useState<Region | string>('Norte');

  useEffect(() => {
    try {
      sessionStorage.setItem(
        RELACION_PROGRESS_KEY,
        JSON.stringify({ date: getTodayKey(), map: relacionScannedConduces })
      );
    } catch {
      // ignore storage errors
    }
  }, [relacionScannedConduces]);

  // Pre-warm camera only if the browser already granted permission.
  // (Requesting permission automatically on page load is blocked on some browsers.)
  useEffect(() => {
    let cancelled = false;

    const warmupCameraIfGranted = async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) return;

        const anyNavigator = navigator as any;
        if (!anyNavigator.permissions?.query) return;

        const status = await anyNavigator.permissions.query({ name: 'camera' });
        if (cancelled || status?.state !== 'granted') return;

        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'environment' },
        });
        stream.getTracks().forEach((track) => track.stop());
      } catch {
        // ignore
      }
    };

    warmupCameraIfGranted();

    return () => {
      cancelled = true;
    };
  }, []);

  const {
    conduces,
    verifiedShipments,
    loading,
    refreshing,
    isProcessing,
    scannedConduces,
    scannedBultos,
    scannedBultoIds,
    lastScannedInfo,
    refreshData,
    handleScanConduce: scanConduce,
    handleScanBulto: scanBulto,
    handleNotFound,
    deleteConduceShipment,
    deleteBultoShipment,
    clearConducesOnly,
    clearBultosOnly,
    isOnline,
    pendingSyncCount,
    isSyncing,
    syncOfflineData,
  } = useFastCargarCamiones(user);

  // Warn user before leaving if there are pending scans
  useBeforeUnload(
    pendingSyncCount > 0,
    `Tienes ${pendingSyncCount} escaneo${pendingSyncCount !== 1 ? 's' : ''} pendiente${pendingSyncCount !== 1 ? 's' : ''} de sincronizar. ¿Seguro que deseas salir?`
  );
  
  // Filter conduces by region
  const filteredConduces = useMemo(() => {
    if (!regionActual || regionActual === 'Todas') return conduces;
    return conduces.filter(c => c.region === regionActual);
  }, [conduces, regionActual]);

  // Filter verified shipments by region
  const filteredVerifiedShipments = useMemo(() => {
    if (!regionActual || regionActual === 'Todas') return verifiedShipments;

    const validTrucks = new Set(getTrucksByRegion(regionActual));
    const conduceRegionMap = new Map<string, string>();
    conduces.forEach(c => {
      if (c.numeroConduce && c.region) {
        conduceRegionMap.set(c.numeroConduce, c.region);
      }
    });

    return verifiedShipments.filter(shipment => {
      const region = conduceRegionMap.get(shipment.conduce_number) || shipment.region || (shipment as any).conduces?.region;
      if (region) {
        return region === regionActual;
      }
      if (shipment.encomendado && shipment.encomendado !== 'Almacen') {
        return validTrucks.has(shipment.encomendado);
      }
      return false;
    });
  }, [verifiedShipments, conduces, regionActual]);

  // Compute scanned state for the filtered region
  const { filteredScannedConduces, filteredScannedBultos, filteredScannedBultoIds } = useMemo(() => {
    const scConduces: Record<string, string[]> = {};
    const scBultos: Record<string, number> = {};
    const scBultoIds: Record<string, string[]> = {};

    filteredVerifiedShipments.forEach(item => {
      const { encomendado, conduce_number, scan_type } = item;
      if (!encomendado) return;

      if (!scConduces[encomendado]) scConduces[encomendado] = [];
      if (!scBultos[encomendado]) scBultos[encomendado] = 0;
      if (!scBultoIds[encomendado]) scBultoIds[encomendado] = [];

      if (scan_type === 'conduce' && !scConduces[encomendado].includes(conduce_number)) {
        scConduces[encomendado] = [...scConduces[encomendado], conduce_number];
      }

      if (scan_type === 'bulto') {
        scBultos[encomendado]++;
        const bultoId = `${conduce_number}-${item.bulto_sequence || 1}`;
        scBultoIds[encomendado] = [...scBultoIds[encomendado], bultoId];
      }
    });

    return {
      filteredScannedConduces: scConduces,
      filteredScannedBultos: scBultos,
      filteredScannedBultoIds: scBultoIds
    };
  }, [filteredVerifiedShipments]);

  // Use last scanned info for persistent display, or current input for immediate feedback
  const displayScanValue = lastScannedInfo?.conduceNumber || currentScanValue;
  const displayScanType = lastScannedInfo?.scanType || currentScanType;
  const displayEncomendado = lastScannedInfo?.encomendado;
  const displayNotFound = lastScannedInfo?.notFound || false;
  const displayDuplicate = lastScannedInfo?.duplicate || false;
  const displayDelivered = lastScannedInfo?.delivered || false;
  const displayUnassigned = lastScannedInfo?.unassigned || false;
  const duplicateEncomendado = lastScannedInfo?.duplicate ? lastScannedInfo.encomendado : undefined;
  
  const normalizedLab = selectedLaboratorio.trim();
  const normalizedRelacion = selectedRelacion.trim();
  const relacionProgressKey =
    normalizedLab && normalizedRelacion
      ? `${normalizedLab}::${normalizedRelacion}`
      : normalizedRelacion;
  const parsedCantidad = parseInt(relacionCantidad, 10);
  const validCantidad = !isNaN(parsedCantidad) && parsedCantidad > 0 ? parsedCantidad : 0;
  const scannedConducesForCurrentRelacion = relacionProgressKey
    ? (relacionScannedConduces[relacionProgressKey] || [])
    : [];
  const scannedCountForRelacion = scannedConducesForCurrentRelacion.length;

  // Scan handlers with selected laboratory, relation and quantity enforcement
  const handleScanConduce = async (encomendado: string, conduceNumber: string) => {
    if (!normalizedLab || !normalizedRelacion || validCantidad <= 0) {
      toast({
        title: 'Datos de relación requeridos',
        description: 'Selecciona el laboratorio e ingresa el número de relación y la cantidad de conduces antes de escanear.',
        variant: 'destructive',
      });
      setCurrentScanValue('');
      return;
    }

    if (scannedCountForRelacion >= validCantidad) {
      toast({
        title: `Relación ${normalizedRelacion} (${normalizedLab}) completada`,
        description: `Ya se escanearon ${scannedCountForRelacion} de ${validCantidad} conduces. Ingresa una nueva relación y cantidad.`,
      });
      setSelectedRelacion('');
      setRelacionCantidad('');
      setCurrentScanValue('');
      return;
    }

    const scannedOk = await scanConduce(
      encomendado,
      conduceNumber,
      normalizedRelacion,
      validCantidad,
      normalizedLab
    );
    if (scannedOk) {
      const currentList = relacionScannedConduces[relacionProgressKey] || [];
      if (!currentList.includes(conduceNumber)) {
        const nextList = [...currentList, conduceNumber];
        setRelacionScannedConduces((prev) => ({
          ...prev,
          [relacionProgressKey]: nextList,
        }));

        // Una vez se alcanza la cantidad esperada, limpiar relación y cantidad para exigir nueva relación
        if (nextList.length >= validCantidad) {
          setLastRelacionNotice({
            tipo: 'completa',
            relacion: normalizedRelacion,
            laboratorio: normalizedLab,
            escaneados: nextList.length,
            cantidad: validCantidad,
          });
          setSelectedRelacion('');
          setRelacionCantidad('');
          toast({
            title: `¡Relación ${normalizedRelacion} (${normalizedLab}) completada! (${nextList.length}/${validCantidad})`,
            description: 'Ingresa el nuevo número de relación y la cantidad de conduces para seguir escaneando.',
          });
        }
      }
    }
    setCurrentScanValue(''); // Clear input after scan
  };

  const handleConfirmIncompleteRelacion = async (missingConduces: string[], nota: string) => {
    if (!normalizedLab || !normalizedRelacion || validCantidad <= 0) return;

    try {
      // Infer fechaCarga from one of the scanned conduces in this relation (if available)
      const firstScanned = scannedConducesForCurrentRelacion[0];
      const matchedConduce = firstScanned
        ? conduces.find((c) => c.numeroConduce === firstScanned)
        : undefined;

      await markRelacionIncompleta({
        relacionNombre: normalizedRelacion,
        laboratorio: normalizedLab,
        expectedTotal: validCantidad,
        scannedConduces: scannedConducesForCurrentRelacion,
        missingConduces,
        fechaCarga: matchedConduce?.fechaCarga,
        nota,
        userId: user?.id,
      });

      setLastRelacionNotice({
        tipo: 'incompleta',
        relacion: normalizedRelacion,
        laboratorio: normalizedLab,
        escaneados: scannedCountForRelacion,
        cantidad: validCantidad,
        faltantes: missingConduces,
      });

      toast({
        title: `Relación ${normalizedRelacion} (${normalizedLab}) marcada como incompleta`,
        description:
          missingConduces.length > 0
            ? `Faltante registrado en Control de Conduces: ${missingConduces.join(', ')}. Ingresa una nueva relación para continuar.`
            : `Registrada como incompleta (${scannedCountForRelacion}/${validCantidad}) en Control de Conduces.`,
      });

      // Reset fields so operator must enter new relation and quantity (keeping selected lab for convenience)
      setSelectedRelacion('');
      setRelacionCantidad('');
      setCurrentScanValue('');
    } catch (error) {
      console.error('Error marcando relación incompleta:', error);
      toast({
        title: 'Error',
        description: 'No se pudo guardar el estado incompleto de la relación.',
        variant: 'destructive',
      });
      throw error;
    }
  };

  const handleResetRelacion = () => {
    setSelectedRelacion('');
    setRelacionCantidad('');
    setCurrentScanValue('');
  };
  
  const handleScanBulto = async (encomendado: string, bultoId: string, conduceNumber: string) => {
    await scanBulto(encomendado, bultoId, conduceNumber);
    setCurrentScanValue(''); // Clear input after scan
  };
  
  const handleUpdateScanValue = (value: string, type: 'conduce' | 'bulto') => {
    setCurrentScanValue(value);
    setCurrentScanType(type);
  };
  
  const handleDeleteConduceShipment = async (conduceNumber: string) => {
    const result = await deleteConduceShipment(conduceNumber);
    setRelacionScannedConduces((prev) => {
      const next: Record<string, string[]> = {};
      Object.entries(prev).forEach(([rel, list]) => {
        next[rel] = list.filter((c) => c !== conduceNumber);
      });
      return next;
    });
    return result;
  };

  const handleDeleteBultoShipment = async (conduceNumber: string) => {
    return await deleteBultoShipment(conduceNumber);
  };
  
  const handleDeleteAllConduces = async () => {
    const result = await clearConducesOnly();
    setRelacionScannedConduces({});
    return result;
  };

  const handleDeleteAllBultos = async () => {
    return await clearBultosOnly();
  };
  
  const loadVerifiedShipments = async () => {
    await refreshData(false);
  };
  
  const exportToExcel = () => {
    // Dynamic import of export functionality
    import('@/hooks/shipment-verification/use-export-shipments')
      .then(module => {
        const { useExportShipments } = module;
        const exportHook = useExportShipments(verifiedShipments, conduces);
        exportHook.exportToExcel();
      })
      .catch(err => console.error('Error exporting:', err));
  };
  
  // Cleanup: wait for pending saves before unmount
  useEffect(() => {
    return () => {
      waitForPendingSaves();
    };
  }, []);

  if (loading) {
    return (
      <Layout>
        <CargarCamionesLoadingScreen message="Cargando Carga de Camiones" />
      </Layout>
    );
  }

  return (
    <Layout>
      <div className="max-w-[1600px] w-full mx-auto px-2 sm:px-6 space-y-6 animate-fade-in pb-8">
        <OfflineIndicator
          isOnline={isOnline}
          pendingSyncCount={pendingSyncCount}
          isSyncing={isSyncing}
          onSync={syncOfflineData}
        />
        
        <CargarCamionesHeader 
          isRefreshing={loading || refreshing} 
          onRefresh={() => refreshData(true)}
          regionActual={regionActual}
          onRegionChange={setRegionActual}
          conduces={conduces}
        />

        <LabBultosStats conduces={filteredConduces} loading={loading} />
        
        <CargarCamionesContent
          conduces={filteredConduces}
          loading={loading}
          scannedConduces={filteredScannedConduces}
          scannedBultos={filteredScannedBultos}
          scannedBultoIds={filteredScannedBultoIds}
          verifiedShipments={filteredVerifiedShipments}
          currentScanValue={currentScanValue}
          currentScanType={currentScanType}
          displayScanValue={displayScanValue}
          displayScanType={displayScanType}
          displayEncomendado={displayEncomendado}
          displayNotFound={displayNotFound}
          displayDuplicate={displayDuplicate}
          displayDelivered={displayDelivered}
          displayUnassigned={displayUnassigned}
          duplicateEncomendado={duplicateEncomendado}
          setCurrentScanValue={setCurrentScanValue}
          setCurrentScanType={setCurrentScanType}
          onScanConduce={handleScanConduce}
          onScanBulto={handleScanBulto}
          onNotFound={handleNotFound}
          onUpdateScanValue={handleUpdateScanValue}
          onDeleteConduceShipment={handleDeleteConduceShipment}
          onDeleteBultoShipment={handleDeleteBultoShipment}
          onDeleteAllConduces={handleDeleteAllConduces}
          onDeleteAllBultos={handleDeleteAllBultos}
          onExportShipments={exportToExcel}
          loadVerifiedShipments={loadVerifiedShipments}
          isProcessing={isProcessing}
          selectedLaboratorio={selectedLaboratorio}
          onLaboratorioChange={(val) => {
            setSelectedLaboratorio(val);
            if (val.trim()) setLastRelacionNotice(null);
          }}
          selectedRelacion={selectedRelacion}
          onRelacionChange={(val) => {
            setSelectedRelacion(val);
            if (val.trim()) setLastRelacionNotice(null);
          }}
          relacionCantidad={relacionCantidad}
          onRelacionCantidadChange={setRelacionCantidad}
          scannedCountForRelacion={scannedCountForRelacion}
          onResetRelacion={handleResetRelacion}
          onOpenMarkIncomplete={() => setShowIncompleteDialog(true)}
          lastRelacionNotice={lastRelacionNotice}
        />

        <IncompleteRelacionDialog
          open={showIncompleteDialog}
          onOpenChange={setShowIncompleteDialog}
          relacionNombre={normalizedRelacion}
          expectedTotal={validCantidad}
          scannedConduces={scannedConducesForCurrentRelacion}
          availableConduces={filteredConduces}
          onConfirm={handleConfirmIncompleteRelacion}
        />
      </div>
    </Layout>
  );
};

export default CargarCamiones;
