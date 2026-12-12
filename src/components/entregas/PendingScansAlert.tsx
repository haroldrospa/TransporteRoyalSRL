import { AlertTriangle, Package, FileText, Truck } from 'lucide-react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { Button } from '@/components/ui/button';
import { useState } from 'react';
import { usePendingScannedConduces } from '@/hooks/usePendingScannedConduces';
import { Conduce } from '@/types/conduces';

interface PendingScansAlertProps {
  userConduces: Conduce[];
}

export const PendingScansAlert = ({ userConduces }: PendingScansAlertProps) => {
  const [isOpen, setIsOpen] = useState(false);
  const { pendingScannedConduces, loading, hasPendingScans } = usePendingScannedConduces(userConduces);

  if (loading || !hasPendingScans) {
    return null;
  }

  return (
    <Collapsible open={isOpen} onOpenChange={setIsOpen} className="w-full mb-2 sm:mb-4">
      <Alert className="border-amber-200 bg-amber-50 dark:bg-amber-500/10 dark:border-amber-500/25">
        <div className="flex items-center justify-between gap-2 w-full">
          <div className="flex items-center gap-2 min-w-0">
            <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-royal-yellow shrink-0" />
            <AlertDescription className="text-amber-800 dark:text-amber-200 font-medium text-xs sm:text-sm">
              Tienes {pendingScannedConduces.length} conduces pendientes de escanear en el proceso de carga
            </AlertDescription>
          </div>
          <CollapsibleTrigger asChild>
            <Button variant="ghost" size="sm" className="text-amber-700 dark:text-royal-yellow hover:text-amber-800 dark:hover:bg-amber-500/15 shrink-0 h-8 px-2.5 text-xs">
              {isOpen ? 'Ocultar' : 'Ver detalles'}
            </Button>
          </CollapsibleTrigger>
        </div>
        
        <CollapsibleContent className="mt-3">
          <Card className="dark:bg-[#141822] dark:border-white/10">
            <CardHeader className="pb-3">
              <CardTitle className="text-base flex items-center gap-2 text-amber-700 dark:text-royal-yellow">
                <Package className="h-4 w-4" />
                Conduces pendientes de escanear
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {pendingScannedConduces.map(({ conduce, missingScans }) => (
                <div 
                  key={conduce.id} 
                  className="bg-white dark:bg-[#1B202E] border border-amber-200 dark:border-white/10 rounded-lg p-3"
                >
                  <div className="flex justify-between items-start mb-2">
                    <div className="flex items-center gap-2">
                      <Truck className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                      <span className="font-mono text-sm font-semibold text-foreground">
                        {conduce.numeroConduce}
                      </span>
                    </div>
                    <div className="flex gap-1 flex-wrap">
                      {missingScans.conduceNotScanned && (
                        <Badge variant="destructive" className="text-xs">
                          <FileText className="h-3 w-3 mr-1" />
                          Conduce no escaneado
                        </Badge>
                      )}
                      {!missingScans.conduceNotScanned && missingScans.missingBultos > 0 && (
                        <Badge variant="outline" className="text-xs border-amber-400 text-amber-700 dark:text-amber-300 dark:border-amber-500/40">
                          <Package className="h-3 w-3 mr-1" />
                          {missingScans.scannedBultos}/{missingScans.totalBultos} bultos
                        </Badge>
                      )}
                    </div>
                  </div>
                  
                  <div className="text-sm text-gray-700 dark:text-slate-200 mb-1">
                    {conduce.razonSocial}
                  </div>
                  
                  {conduce.ciudad && (
                    <div className="text-xs text-gray-500 dark:text-slate-400 mb-2">
                      {conduce.ciudad}
                    </div>
                  )}
                  
                  <div className="text-xs text-amber-700 dark:text-amber-300 font-medium">
                    {missingScans.conduceNotScanned ? (
                      '• Necesita escanear el conduce en el proceso de carga'
                    ) : missingScans.missingBultos > 0 ? (
                      `• Faltan ${missingScans.missingBultos} bultos por escanear`
                    ) : null}
                  </div>
                </div>
              ))}
              
              <div className="mt-3 p-3 bg-blue-50 dark:bg-blue-500/10 border border-blue-200 dark:border-blue-500/25 rounded-lg">
                <p className="text-sm text-blue-800 dark:text-blue-200">
                  <strong>Nota:</strong> Estos conduces necesitan ser escaneados en el proceso de "Cargar Camiones" 
                  antes de poder ser entregados correctamente.
                </p>
              </div>
            </CardContent>
          </Card>
        </CollapsibleContent>
      </Alert>
    </Collapsible>
  );
};