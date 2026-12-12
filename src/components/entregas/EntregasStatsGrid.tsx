import { Package, Truck, Clock } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Conduce } from '@/types/conduces';

interface EntregasStatsGridProps {
  stats: {
    totalClientes: number;
    totalBultos: number;
    totalConduces: number;
  };
  pendingDeliveries: Conduce[];
  isAdmin?: boolean;
}

export const EntregasStatsGrid = ({
  stats,
  pendingDeliveries,
  isAdmin = false
}: EntregasStatsGridProps) => {
  const priorityCount = pendingDeliveries.filter(d => d.prioridad).length;
  
  return (
    <div className="grid grid-cols-3 gap-2 md:gap-4">
      {/* Clientes */}
      <Card className="bg-white dark:bg-[#171B24] shadow-xs md:shadow-sm border border-slate-200 dark:border-white/[0.08] hover:shadow-md hover:border-royal-blue/30 dark:hover:border-royal-yellow/40 transition-all">
        <CardContent className="p-2.5 md:p-5">
          <div className="flex flex-col md:flex-row md:items-center gap-1 md:gap-4">
            <div className="flex items-center gap-1.5 md:block">
              <div className="p-1.5 md:p-3 bg-royal-blue dark:ring-1 dark:ring-royal-yellow/30 rounded-lg md:rounded-xl shadow-xs shrink-0">
                <Truck className="h-3.5 w-3.5 md:h-6 md:w-6 text-royal-yellow" />
              </div>
              <p className="text-xl font-bold text-royal-blue dark:text-white leading-none md:hidden">{stats.totalClientes}</p>
            </div>
            <div className="min-w-0">
              <p className="text-[10px] md:text-xs font-bold text-amber-500 dark:text-royal-yellow uppercase tracking-wider md:mb-1 truncate">Clientes</p>
              <p className="hidden md:block text-3xl font-bold text-royal-blue dark:text-white leading-none">{stats.totalClientes}</p>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Bultos */}
      <Card className="bg-white dark:bg-[#171B24] shadow-xs md:shadow-sm border border-slate-200 dark:border-white/[0.08] hover:shadow-md hover:border-royal-blue/30 dark:hover:border-royal-yellow/40 transition-all">
        <CardContent className="p-2.5 md:p-5">
          <div className="flex flex-col md:flex-row md:items-center gap-1 md:gap-4">
            <div className="flex items-center gap-1.5 md:block">
              <div className="p-1.5 md:p-3 bg-royal-blue dark:ring-1 dark:ring-royal-yellow/30 rounded-lg md:rounded-xl shadow-xs shrink-0">
                <Package className="h-3.5 w-3.5 md:h-6 md:w-6 text-royal-yellow" />
              </div>
              <p className="text-xl font-bold text-royal-blue dark:text-white leading-none md:hidden">{stats.totalBultos}</p>
            </div>
            <div className="min-w-0">
              <p className="text-[10px] md:text-xs font-bold text-amber-500 dark:text-royal-yellow uppercase tracking-wider md:mb-1 truncate">Bultos</p>
              <p className="hidden md:block text-3xl font-bold text-royal-blue dark:text-white leading-none">{stats.totalBultos}</p>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Pendientes */}
      <Card className="bg-white dark:bg-[#171B24] shadow-xs md:shadow-sm border border-slate-200 dark:border-white/[0.08] hover:shadow-md hover:border-royal-blue/30 dark:hover:border-royal-yellow/40 transition-all">
        <CardContent className="p-2.5 md:p-5">
          <div className="flex flex-col md:flex-row md:items-center gap-1 md:gap-4">
            <div className="flex items-center gap-1.5 md:block">
              <div className="p-1.5 md:p-3 bg-royal-blue dark:ring-1 dark:ring-royal-yellow/30 rounded-lg md:rounded-xl shadow-xs shrink-0">
                <Clock className="h-3.5 w-3.5 md:h-6 md:w-6 text-royal-yellow" />
              </div>
              <p className="text-xl font-bold text-royal-blue dark:text-white leading-none md:hidden">{pendingDeliveries.length}</p>
            </div>
            <div className="flex flex-col justify-center min-w-0">
              <div className="flex items-center gap-1 md:block">
                <p className="text-[10px] md:text-xs font-bold text-amber-500 dark:text-royal-yellow uppercase tracking-wider md:mb-1 truncate">Pendientes</p>
                {priorityCount > 0 && (
                  <span className="md:hidden text-[9px] font-semibold text-amber-700 dark:text-royal-yellow bg-amber-50 dark:bg-royal-yellow/15 border border-amber-200 dark:border-royal-yellow/40 px-1 rounded leading-tight shrink-0">
                    {priorityCount}!
                  </span>
                )}
              </div>
              <div className="hidden md:flex items-center gap-3">
                <p className="text-3xl font-bold text-royal-blue dark:text-white leading-none">{pendingDeliveries.length}</p>
                {priorityCount > 0 && (
                  <Badge variant="outline" className="bg-amber-50 dark:bg-royal-yellow/15 text-amber-600 dark:text-royal-yellow border-amber-200 dark:border-royal-yellow/40 text-xs px-2 py-0.5 rounded-md">
                    {priorityCount} prioritarias
                  </Badge>
                )}
              </div>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
};