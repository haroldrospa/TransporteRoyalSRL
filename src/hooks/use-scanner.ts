
import { useState, useRef, useEffect } from 'react';
import { Conduce } from '@/types/conduces';
import { useAuth } from '@/contexts/AuthContext';

// Helper function to emit status messages
const emitStatusMessage = (text: string, type: 'success' | 'info' | 'warning' | 'error') => {
  const event = new CustomEvent('scan-status-message', {
    detail: { text, type }
  });
  window.dispatchEvent(event);
};

export interface ScanResult {
  type: 'success' | 'duplicate' | 'error';
  message: string;
  value?: string;
  encomendado?: string;
  bultos?: number;
}

interface UseScannerProps {
  conduces: Conduce[];
  scannedConduces: Record<string, string[]>;
  scannedBultos: Record<string, number>;
  scannedBultoIds: Record<string, string[]>;
  onScanConduce: (encomendado: string, conduceNumber: string) => void;
  onScanBulto: (encomendado: string, bultoId: string, conduceNumber: string) => void;
  onNotFound: (scanValue: string, scanType: 'conduce' | 'bulto') => void;
  onUpdateScanValue: (value: string, type: 'conduce' | 'bulto') => void;
  isProcessing: boolean;
  selectedLaboratorio?: string;
  selectedRelacion?: string;
  relacionCantidad?: number;
  scannedCountForRelacion?: number;
}

export const useScanner = ({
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
  relacionCantidad = 0,
  scannedCountForRelacion = 0
}: UseScannerProps) => {
  const { user } = useAuth();
  const isEscaneadorConduces = user?.puesto === 'Escaneador de conduces' || user?.puesto === 'Despachador' || user?.nivel === 3;
  const isEscaneadorBultos = user?.puesto === 'Escaneador de bultos' || user?.nivel === 7;
  
  const [scanValue, setScanValue] = useState('');
  const [scanType, setScanType] = useState<'conduce' | 'bulto'>(isEscaneadorBultos ? 'bulto' : 'conduce');
  const [scanResult, setScanResult] = useState<ScanResult | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [lastScrollPosition, setLastScrollPosition] = useState(0);

  // Sync scanType if user profile loads after initial mount
  useEffect(() => {
    if (isEscaneadorBultos) {
      setScanType('bulto');
    } else if (isEscaneadorConduces) {
      setScanType('conduce');
    }
  }, [isEscaneadorBultos, isEscaneadorConduces]);

  const isConduceScanLocked =
    scanType === 'conduce' &&
    (!selectedLaboratorio?.trim() ||
      !selectedRelacion?.trim() ||
      !relacionCantidad ||
      relacionCantidad <= 0 ||
      scannedCountForRelacion >= relacionCantidad);

  // Focus input after scan completion (only if enabled and not typing in another input)
  useEffect(() => {
    if (!isProcessing && !isConduceScanLocked && inputRef.current) {
      const tryFocus = () => {
        const activeEl = document.activeElement;
        if (
          activeEl &&
          activeEl !== inputRef.current &&
          (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA' || activeEl.tagName === 'SELECT')
        ) {
          return;
        }
        inputRef.current?.focus({ preventScroll: true });
      };
      tryFocus();
      const timer = setTimeout(tryFocus, 50);
      return () => clearTimeout(timer);
    }
  }, [isProcessing, isConduceScanLocked]);

  // Update the parent component with current scan value and type
  const handleScanValueChange = (value: string) => {
    setScanValue(value);
    onUpdateScanValue(value, scanType);
  };

  // Update scan type and notify parent
  const handleScanTypeChange = (type: 'conduce' | 'bulto') => {
    if (isEscaneadorConduces && type !== 'conduce') return;
    if (isEscaneadorBultos && type !== 'bulto') return;
    setScanType(type);
    onUpdateScanValue(scanValue, type);
    if (inputRef.current) {
      inputRef.current.focus({ preventScroll: true });
    }
  };

  const handleScan = (directValue?: string) => {
    // Store scroll position before any processing
    setLastScrollPosition(window.scrollY);
    
    if (isProcessing) {
      return;
    }

    if (isEscaneadorConduces && scanType !== 'conduce') {
      emitStatusMessage('Su usuario solo tiene permisos para escanear conduces', 'error');
      return;
    }
    if (isEscaneadorBultos && scanType !== 'bulto') {
      emitStatusMessage('Su usuario solo tiene permisos para escanear bultos', 'error');
      return;
    }

    const valueToUse = directValue !== undefined ? directValue : scanValue;
    const normalizedValue = valueToUse.trim();

    if (!normalizedValue) {
      emitStatusMessage('Por favor ingrese un valor para escanear', 'warning');
      return;
    }

    // Validate that laboratory, relation number and quantity are set and not completed when scanning conduces
    if (scanType === 'conduce') {
      if (!selectedLaboratorio?.trim()) {
        emitStatusMessage('Debe seleccionar el laboratorio antes de escanear conduces', 'error');
        return;
      }
      if (!selectedRelacion?.trim()) {
        emitStatusMessage('Debe ingresar el número de relación antes de escanear conduces', 'error');
        return;
      }
      if (!relacionCantidad || relacionCantidad <= 0) {
        emitStatusMessage('Debe ingresar la cantidad de conduces de la relación antes de escanear', 'error');
        return;
      }
      if (scannedCountForRelacion >= relacionCantidad) {
        emitStatusMessage(
          `La relación ${selectedRelacion.trim()} ya alcanzó los ${relacionCantidad} conduces. Inicie una nueva relación o ajuste la cantidad.`,
          'warning'
        );
        return;
      }
    }

    onUpdateScanValue(normalizedValue, scanType);

    // IMPORTANT:
    // - We still try to resolve the conduce locally to display friendly info
    // - But we ALWAYS delegate the final decision (duplicate/delivered/unassigned/notFound)
    //   to the parent handlers, which also consult local refs + DB.
    const bultoConduceNumber = normalizedValue.includes('-')
      ? normalizedValue.split('-')[0]
      : normalizedValue;

    const localConduce = conduces.find((c) =>
      c.numeroConduce === (scanType === 'bulto' ? bultoConduceNumber : normalizedValue)
    );

    const encomendado = localConduce?.encomendado || '';

    // Anunciar por voz el encomendado al que está asignado (si está activado en config)
    const voiceEnabled = localStorage.getItem('cargarCamionesVoiceEnabled') !== 'false';
    if (voiceEnabled && encomendado && 'speechSynthesis' in window) {
      try {
        const rate = parseFloat(localStorage.getItem('cargarCamionesVoiceRate') || '1') || 1;
        const pitch = parseFloat(localStorage.getItem('cargarCamionesVoicePitch') || '1') || 1;
        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(encomendado);
        utterance.lang = 'es-ES';
        utterance.rate = Math.min(2, Math.max(0.5, rate));
        utterance.pitch = Math.min(2, Math.max(0, pitch));
        utterance.volume = 1;
        window.speechSynthesis.speak(utterance);
      } catch (e) {
        console.warn('Voice announcement failed:', e);
      }
    }

    if (scanType === 'conduce') {
      setScanResult({
        type: 'success',
        message: 'Procesando conduce...',
        value: normalizedValue,
        encomendado: encomendado || undefined,
        bultos: localConduce?.cantidadBultos,
      });

      // Always call the handler so the UI result box gets updated (duplicate/notFound/etc.).
      onScanConduce(encomendado, normalizedValue);
    } else {
      // For bultos, we pass the RAW scanned value as bultoId.
      // The handler will auto-asign bulto_sequence when the barcode doesn't include it.
      setScanResult({
        type: 'success',
        message: 'Procesando bulto...',
        value: normalizedValue,
        encomendado: encomendado || undefined,
      });

      onScanBulto(encomendado, normalizedValue, bultoConduceNumber);
    }
    
    setScanValue('');
    if (inputRef.current) {
      inputRef.current.focus({ preventScroll: true });
    }
  };

  return {
    scanValue,
    setScanValue: handleScanValueChange,
    scanType,
    setScanType: handleScanTypeChange,
    handleScan,
    inputRef,
    scanResult
  };
};
