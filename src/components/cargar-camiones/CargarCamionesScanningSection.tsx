
import ScanningStation from './ScanningStation';
import ScanResultDisplay from './ScanResultDisplay';
import { Conduce } from '@/types/conduces';
import type { LastRelacionNotice } from './RelacionSelector';

interface CargarCamionesScanningSectionProps {
  conduces: Conduce[];
  scannedConduces: Record<string, string[]>;
  scannedBultos: Record<string, number>;
  scannedBultoIds: Record<string, string[]>;
  onScanConduce: (encomendado: string, conduceNumber: string) => void;
  onScanBulto: (encomendado: string, bultoId: string, conduceNumber: string) => void;
  onNotFound: (scanValue: string, scanType: 'conduce' | 'bulto') => void;
  onUpdateScanValue: (value: string, type: 'conduce' | 'bulto') => void;
  scanValue: string;
  scanType: 'conduce' | 'bulto';
  displayEncomendado?: string;
  displayNotFound?: boolean;
  displayDuplicate?: boolean;
  displayDelivered?: boolean;
  displayUnassigned?: boolean;
  duplicateEncomendado?: string;
  setScanValue: (val: string) => void;
  setScanType: (type: 'conduce' | 'bulto') => void;
  isProcessing: boolean;
  selectedLaboratorio: string;
  onLaboratorioChange: (laboratorio: string) => void;
  selectedRelacion: string;
  onRelacionChange: (relacion: string) => void;
  relacionCantidad: string;
  onRelacionCantidadChange: (cantidad: string) => void;
  scannedCountForRelacion: number;
  onResetRelacion: () => void;
  onOpenMarkIncomplete: () => void;
  lastRelacionNotice?: LastRelacionNotice | null;
}

const CargarCamionesScanningSection = ({
  conduces,
  scannedConduces,
  scannedBultos,
  scannedBultoIds,
  onScanConduce,
  onScanBulto,
  onNotFound,
  onUpdateScanValue,
  scanValue,
  scanType,
  displayEncomendado,
  displayNotFound,
  displayDuplicate,
  displayDelivered,
  displayUnassigned,
  duplicateEncomendado,
  setScanValue,
  setScanType,
  isProcessing,
  selectedLaboratorio,
  onLaboratorioChange,
  selectedRelacion,
  onRelacionChange,
  relacionCantidad,
  onRelacionCantidadChange,
  scannedCountForRelacion,
  onResetRelacion,
  onOpenMarkIncomplete,
  lastRelacionNotice
}: CargarCamionesScanningSectionProps) => {
  return (
    <div className="grid grid-cols-1 gap-4">
      <ScanningStation
        conduces={conduces}
        scannedConduces={scannedConduces}
        scannedBultos={scannedBultos}
        scannedBultoIds={scannedBultoIds}
        onScanConduce={onScanConduce}
        onScanBulto={onScanBulto}
        onNotFound={onNotFound}
        onUpdateScanValue={onUpdateScanValue}
        isProcessing={isProcessing}
        selectedLaboratorio={selectedLaboratorio}
        onLaboratorioChange={onLaboratorioChange}
        selectedRelacion={selectedRelacion}
        onRelacionChange={onRelacionChange}
        relacionCantidad={relacionCantidad}
        onRelacionCantidadChange={onRelacionCantidadChange}
        scannedCountForRelacion={scannedCountForRelacion}
        onResetRelacion={onResetRelacion}
        onOpenMarkIncomplete={onOpenMarkIncomplete}
        lastRelacionNotice={lastRelacionNotice}
      />
      <ScanResultDisplay
        scanValue={scanValue}
        scanType={scanType}
        conduces={conduces}
        scannedBultoIds={scannedBultoIds}
        selectedRelacion={selectedRelacion}
        displayEncomendado={displayEncomendado}
        displayNotFound={displayNotFound}
        displayDuplicate={displayDuplicate}
        displayDelivered={displayDelivered}
        displayUnassigned={displayUnassigned}
        duplicateEncomendado={duplicateEncomendado}
      />
    </div>
  );
};

export default CargarCamionesScanningSection;
