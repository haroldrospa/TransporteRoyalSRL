import { Conduce } from '@/types/conduces';
import { useScanner } from '@/hooks/use-scanner';
import ScanTypeSelector from './ScanTypeSelector';
import ScanInput from './ScanInput';
import RelacionSelector, { LastRelacionNotice } from './RelacionSelector';

interface ScanningStationProps {
  conduces: Conduce[];
  scannedConduces: Record<string, string[]>;
  scannedBultos: Record<string, number>;
  scannedBultoIds: Record<string, string[]>;
  onScanConduce: (encomendado: string, conduceNumber: string) => void;
  onScanBulto: (encomendado: string, bultoId: string, conduceNumber: string) => void;
  onNotFound: (scanValue: string, scanType: 'conduce' | 'bulto') => void;
  onUpdateScanValue: (value: string, type: 'conduce' | 'bulto') => void;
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

const ScanningStation = ({
  conduces,
  scannedConduces,
  scannedBultos,
  scannedBultoIds,
  onScanConduce,
  onScanBulto,
  onNotFound,
  onUpdateScanValue,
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
  lastRelacionNotice,
}: ScanningStationProps) => {
  const parsedCantidad = parseInt(relacionCantidad, 10);
  const validCantidad = !isNaN(parsedCantidad) && parsedCantidad > 0 ? parsedCantidad : 0;

  const {
    scanValue,
    setScanValue,
    scanType,
    setScanType,
    handleScan,
    inputRef,
    scanResult,
  } = useScanner({
    conduces,
    scannedConduces,
    scannedBultos,
    scannedBultoIds,
    onScanConduce,
    onScanBulto,
    onNotFound,
    onUpdateScanValue,
    isProcessing,
    selectedLaboratorio,
    selectedRelacion,
    relacionCantidad: validCantidad,
    scannedCountForRelacion,
  });

  const isRelacionConfigured = Boolean(
    selectedLaboratorio.trim() && selectedRelacion.trim() && validCantidad > 0
  );
  const isRelacionCompleted = isRelacionConfigured && scannedCountForRelacion >= validCantidad;
  const isScanDisabled = scanType === 'conduce' && (!isRelacionConfigured || isRelacionCompleted);

  const disabledMessage = !isRelacionConfigured
    ? 'Selecciona laboratorio, número de relación y cantidad para escanear'
    : `Relación ${selectedRelacion.trim()} completada (${scannedCountForRelacion}/${validCantidad})`;

  return (
    <div className="space-y-4 p-4 px-0">
      <h1 className="text-2xl font-bold mb-6 mx-[15px]">Escanear Conduces y Bultos</h1>

      <ScanTypeSelector scanType={scanType} onScanTypeChange={setScanType} />

      {scanType === 'conduce' && (
        <div className="mx-[15px]">
          <RelacionSelector
            selectedLaboratorio={selectedLaboratorio}
            onLaboratorioChange={onLaboratorioChange}
            selectedRelacion={selectedRelacion}
            onRelacionChange={onRelacionChange}
            relacionCantidad={relacionCantidad}
            onRelacionCantidadChange={onRelacionCantidadChange}
            scannedCountForRelacion={scannedCountForRelacion}
            onResetRelacion={onResetRelacion}
            onOpenMarkIncomplete={onOpenMarkIncomplete}
            lastNotice={lastRelacionNotice}
            onReadyToScan={() => {
              inputRef.current?.focus({ preventScroll: true });
            }}
            disabled={isProcessing}
          />
        </div>
      )}

      <div className="mx-[15px]">
        <ScanInput
          value={scanValue}
          onChange={setScanValue}
          onScan={handleScan}
          scanType={scanType}
          inputRef={inputRef}
          isProcessing={isProcessing}
          scanResult={scanResult}
          disabled={isScanDisabled}
          disabledMessage={disabledMessage}
        />
      </div>
    </div>
  );
};

export default ScanningStation;
