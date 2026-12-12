import React, { memo, Suspense, lazy, useMemo, useState } from 'react';
import { Skeleton } from '@/components/ui/skeleton';
import { Conduce } from '@/types/conduces';
import { AlertTriangle, MapPin, Truck, Warehouse, Navigation, Loader2 } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { MapaChoferEntregas } from './MapaChoferEntregas';
import { WarehouseDeliveriesSection } from './WarehouseDeliveriesSection';
import { useData } from '@/contexts/DataContext';
import { useConduceProximity } from '@/hooks/useConduceProximity';

// Lazy load table wrapper for better performance
const LazyEntregasTableWrapper = lazy(() => import('./EntregasTableWrapper').then(module => ({
  default: module.EntregasTableWrapper
})));

interface PendingOnlyTableProps {
  filteredPending: Conduce[];
  filteredWarehouse?: Conduce[];
  loadingWarehouse?: boolean;
  handleDeliverySelection: (conduce: Conduce) => void;
  handleReturnSelection: (conduce: Conduce) => void;
  openGoogleMaps: (ubicacion: string | undefined, clienteNombre?: string) => void;
  showDetails: (conduce: Conduce) => void;
  renderStatusBadge: (estado: string) => JSX.Element;
  isSubmitting: boolean;
  clienteBultosStats?: Record<string, {
    totalBultos: number;
    totalConduces: number;
  }>;
  isAdmin?: boolean;
  searchBar?: React.ReactNode;
  onUpdateRoute?: (conduceId: string, newRoute: string) => Promise<boolean>;
  onMoveToTruck?: (conduceId: string) => Promise<boolean>;
  userCamion?: string;
}

const TableSkeleton = memo(() => (
  <div className="space-y-4">
    <Skeleton className="h-12 w-full" />
    <Skeleton className="h-10 w-full" />
    <Skeleton className="h-10 w-full" />
    <Skeleton className="h-10 w-full" />
  </div>
));
TableSkeleton.displayName = 'TableSkeleton';

export const PendingOnlyTable = memo(({
  filteredPending,
  filteredWarehouse = [],
  loadingWarehouse = false,
  handleDeliverySelection,
  handleReturnSelection,
  openGoogleMaps,
  showDetails,
  renderStatusBadge,
  isSubmitting,
  clienteBultosStats,
  isAdmin = false,
  searchBar,
  onUpdateRoute,
  onMoveToTruck,
  userCamion
}: PendingOnlyTableProps) => {
  const { getClienteByNumero } = useData();
  const [activeSubTab, setActiveSubTab] = useState<'camion' | 'almacen'>('camion');

  // Proximidad GPS y ordenamiento por cercanía
  const {
    userLocation,
    isLoadingGps,
    gpsError,
    requestGpsLocation,
    distancesMap,
    nearestClient,
    sortedConduces
  } = useConduceProximity({
    conduces: filteredPending,
    getClienteByNumero,
    defaultSortByProximity: true
  });

  // Calcular clientes sin ubicación (para camión)
  const clientesWithoutLocation = useMemo(() => {
    const uniqueClients = new Map<string, { razonSocial: string; numeroCliente: string }>();
    
    filteredPending.forEach(conduce => {
      const client = getClienteByNumero(conduce.numeroCliente);
      const loc = client?.ubicacion || conduce.ubicacion;

      if (!loc || loc.trim().length === 0) {
        const key = conduce.numeroCliente;
        if (!uniqueClients.has(key)) {
          uniqueClients.set(key, {
            razonSocial: conduce.razonSocial || 'Sin nombre',
            numeroCliente: conduce.numeroCliente
          });
        }
      }
    });
    
    return Array.from(uniqueClients.values());
  }, [filteredPending, getClienteByNumero]);

  return (
    <div className="w-full">
      {/* Cabecera y pestañas Camión vs Almacén */}
      <div className="p-2.5 sm:p-3 pb-2 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 sm:gap-3">
        <div>
          <h3 className="text-base sm:text-lg font-semibold text-foreground leading-tight">
            {activeSubTab === 'camion' ? 'Conduces en Camión' : 'Conduces en Almacén'}
          </h3>
          <p className="text-xs text-muted-foreground hidden md:block">
            {activeSubTab === 'camion'
              ? 'Conduces listos para entrega en ruta hoy'
              : 'Conduces guardados en almacén (puedes cambiarles la ruta o cargarlos al camión)'}
          </p>
        </div>

        {/* Pestañas compactas adaptables */}
        <div className="grid grid-cols-2 sm:flex items-center gap-1 bg-muted/60 p-1 rounded-xl border border-border/60 w-full sm:w-auto">
          <button
            type="button"
            onClick={() => setActiveSubTab('camion')}
            className={`flex items-center justify-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
              activeSubTab === 'camion'
                ? 'bg-royal-blue text-white dark:ring-1 dark:ring-royal-yellow/35 shadow-xs'
                : 'bg-transparent text-muted-foreground hover:text-foreground hover:bg-background/50'
            }`}
          >
            <Truck className={`h-3.5 w-3.5 shrink-0 ${activeSubTab === 'camion' ? 'text-royal-yellow' : ''}`} />
            <span className="truncate">En Camión ({filteredPending.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveSubTab('almacen')}
            className={`flex items-center justify-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
              activeSubTab === 'almacen'
                ? 'bg-amber-600 text-white shadow-xs'
                : 'bg-transparent text-muted-foreground hover:text-foreground hover:bg-background/50'
            }`}
          >
            <Warehouse className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">En Almacén ({filteredWarehouse.length})</span>
          </button>
        </div>
      </div>

      {/* Contenido según pestaña activa */}
      {activeSubTab === 'almacen' ? (
        <>
          {/* Barra de búsqueda en Almacén */}
          {searchBar && (
            <div className="bg-card rounded-lg border border-border/70 shadow-xs p-2.5 sm:p-3.5 mb-2.5 sm:mb-3 mx-2">
              {searchBar}
            </div>
          )}
          <WarehouseDeliveriesSection
            conduces={filteredWarehouse}
            loading={loadingWarehouse}
            onUpdateRoute={onUpdateRoute || (async () => false)}
            onMoveToTruck={onMoveToTruck || (async () => false)}
            openGoogleMaps={openGoogleMaps}
            userCamion={userCamion}
            isAdmin={isAdmin}
          />
        </>
      ) : (
        <>
          {filteredPending.length > 0 && (
            <div className="px-2 mb-2.5 sm:mb-4">
              <MapaChoferEntregas 
                conduces={sortedConduces} 
                openGoogleMaps={openGoogleMaps} 
                onDelivery={handleDeliverySelection} 
                onReturn={handleReturnSelection} 
              />
            </div>
          )}
          
          {/* Advertencia de clientes sin ubicación */}
          {clientesWithoutLocation.length > 0 && (
            <Alert variant="destructive" className="mb-2.5 sm:mb-4 mx-2 w-auto bg-amber-50 dark:bg-amber-950/35 border-amber-300 dark:border-amber-600/50 text-amber-900 dark:text-amber-200 p-3">
              <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-royal-yellow" />
              <AlertTitle className="text-amber-800 dark:text-royal-yellow text-xs sm:text-sm font-semibold flex items-center gap-1.5">
                <MapPin className="h-3.5 w-3.5 sm:h-4 sm:w-4 shrink-0" />
                {clientesWithoutLocation.length} cliente{clientesWithoutLocation.length !== 1 ? 's' : ''} sin ubicación guardada
              </AlertTitle>
              <AlertDescription className="text-amber-700 dark:text-amber-200/80 mt-1.5">
                <div className="flex flex-wrap gap-1.5 mt-1">
                  {clientesWithoutLocation.slice(0, 5).map((cliente, idx) => (
                    <span key={idx} className="inline-flex items-center px-2 py-0.5 rounded-md bg-amber-100 dark:bg-amber-500/15 text-amber-800 dark:text-amber-200 border border-transparent dark:border-amber-500/25 text-[11px] font-medium">
                      {cliente.razonSocial} ({cliente.numeroCliente})
                    </span>
                  ))}
                  {clientesWithoutLocation.length > 5 && (
                    <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-amber-200 dark:bg-amber-500/25 text-amber-800 dark:text-royal-yellow text-[11px] font-medium">
                      +{clientesWithoutLocation.length - 5} más
                    </span>
                  )}
                </div>
              </AlertDescription>
            </Alert>
          )}
          
          {/* Barra de búsqueda justo encima de la lista de conduces */}
          {searchBar && (
            <div className="bg-card rounded-lg border border-border/70 shadow-xs p-2.5 sm:p-3.5 mb-2.5 sm:mb-3 mx-2">
              {searchBar}
            </div>
          )}

          {/* Aviso compacto solo si falta activar el GPS */}
          {filteredPending.length > 0 && !userLocation && !isLoadingGps && (
            <div className="mx-2 mb-3">
              <div className="px-3.5 py-2 rounded-xl border border-dashed border-blue-300/80 bg-blue-50/50 dark:bg-blue-950/20 flex items-center justify-between flex-wrap gap-2 text-xs text-slate-700 dark:text-slate-300">
                <div className="flex items-center gap-2 min-w-0">
                  <Navigation className="h-3.5 w-3.5 text-blue-600 shrink-0" />
                  <span className="truncate">
                    {gpsError || 'Activa tu GPS para mostrar de primero la farmacia más cercana a ti.'}
                  </span>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => requestGpsLocation(false)}
                  disabled={isLoadingGps}
                  className="h-7 px-2.5 text-xs font-medium border-blue-200 bg-white text-blue-700 hover:bg-blue-50 rounded-lg ml-auto shrink-0"
                >
                  {isLoadingGps ? (
                    <>
                      <Loader2 className="h-3 w-3 mr-1 animate-spin text-blue-600" />
                      Buscando GPS...
                    </>
                  ) : (
                    <>
                      <Navigation className="h-3 w-3 mr-1 text-blue-600" />
                      Activar GPS
                    </>
                  )}
                </Button>
              </div>
            </div>
          )}

          <Suspense fallback={<TableSkeleton />}>
            <LazyEntregasTableWrapper 
              conduces={sortedConduces} 
              onDelivery={handleDeliverySelection} 
              onReturn={handleReturnSelection} 
              openGoogleMaps={openGoogleMaps} 
              renderStatusBadge={renderStatusBadge} 
              isSubmitting={isSubmitting} 
              type="pending" 
              clienteBultosStats={clienteBultosStats} 
              isAdmin={isAdmin}
              distancesMap={distancesMap}
              nearestClientConduceId={nearestClient?.conduce.id}
            />
          </Suspense>
        </>
      )}
    </div>
  );
});

PendingOnlyTable.displayName = 'PendingOnlyTable';