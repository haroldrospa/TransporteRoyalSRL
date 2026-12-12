
import { OptimizedConducesTable } from './OptimizedConducesTable';
import { Conduce } from '@/types/conduces';

interface EntregasTableWrapperProps {
  conduces: Conduce[];
  onDelivery: (conduce: Conduce) => void;
  onReturn: (conduce: Conduce) => void;
  openGoogleMaps: (ubicacion: string | undefined, clienteNombre?: string) => void;
  showDetails?: (conduce: Conduce) => void;
  renderStatusBadge: (estado: string) => JSX.Element;
  isSubmitting: boolean;
  type: 'pending' | 'completed' | 'returned';
  clienteBultosStats?: Record<string, { totalBultos: number; totalConduces: number }>;
  isAdmin?: boolean;
  distancesMap?: Map<string, number>;
  nearestClientConduceId?: string;
}

export const EntregasTableWrapper = ({
  conduces,
  onDelivery,
  onReturn,
  openGoogleMaps,
  showDetails,
  renderStatusBadge,
  isSubmitting,
  type,
  clienteBultosStats,
  isAdmin = false,
  distancesMap,
  nearestClientConduceId
}: EntregasTableWrapperProps) => {
  return (
    <div className="md:rounded-lg md:border md:border-slate-200 dark:md:border-white/[0.08] md:bg-white dark:md:bg-[#141720] md:shadow-sm overflow-x-auto w-full">
      <OptimizedConducesTable
        conduces={conduces}
        onDelivery={onDelivery}
        onReturn={onReturn}
        openGoogleMaps={openGoogleMaps}
        showDetails={showDetails}
        renderStatusBadge={renderStatusBadge}
        isSubmitting={isSubmitting}
        type={type}
        clienteBultosStats={clienteBultosStats}
        isAdmin={isAdmin}
        distancesMap={distancesMap}
        nearestClientConduceId={nearestClientConduceId}
      />
    </div>
  );
};
