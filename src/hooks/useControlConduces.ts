import { useState, useEffect, useCallback, useRef } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import { User } from '@/contexts/AuthContext';
import { Region } from '@/types/conduces';

export function normalizeLaboratorioName(raw?: string | null): string {
  const clean = (raw || '').trim();
  if (!clean) return 'Sin laboratorio';
  const lower = clean
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  if (lower === 'lam') return 'LAM';
  if (lower.includes('fersuaz')) return 'Fersuaz';
  if (lower.includes('taapharm') || lower.includes('taa pharm')) return 'Taapharmaceutica';
  if (lower.includes('innovacion')) return 'Innovacion Quimica';
  if (lower.includes('krishpar')) return 'Krishpar Care Dominicana';
  return clean;
}

export interface RelacionConducesData {
  id: string;
  relacionFechaId?: string;
  fecha: string;
  laboratorio: string;
  relacion: {
    id: string;
    nombre: string;
    descripcion?: string;
  };
  totalConduces: number;
  conducesRecibidosNave: number;
  conducesPendientesNave: number;
  conducesNoRecibidos: number;
  listaConduces: string[];
  conducesRecibidosLista: string[];
  conducesNoRecibidosLista: string[];
  conducesSinRelacion: string[];
  completado: boolean;
  region?: Region;
  enviadoLaboratorio?: boolean;
  fechaEnvioLaboratorio?: string;
  esIncompleta?: boolean;
  conducesFaltantesCarga?: string[];
  cantidadEsperada?: number;
  notaIncompleta?: string;
}

interface IncompleteInfo {
  esIncompleta: boolean;
  conducesFaltantes: string[];
  cantidadEsperada?: number;
  nota?: string;
}

interface ScanResult {
  conduceNumber: string;
  fechaCarga?: string;
  relacionNombre?: string;
  error?: boolean;
  errorMessage?: string;
}

const CACHE_STORAGE_KEY = 'control_conduces_relaciones_cache_v3';
const PAGE_SIZE = 1000;
const CONCURRENCY_LIMIT = 6;

// In-memory cache for instant revisits without waiting for network
let memoryCache: Record<string, RelacionConducesData[]> | null = null;

export function clearControlConducesCache(): void {
  memoryCache = null;
  try {
    sessionStorage.removeItem(CACHE_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

function isValidRelacionesCache(data: unknown): data is Record<string, RelacionConducesData[]> {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return false;
  return Object.values(data as Record<string, unknown>).every((val) => Array.isArray(val));
}

function readInitialCache(): Record<string, RelacionConducesData[]> | null {
  if (memoryCache && isValidRelacionesCache(memoryCache)) return memoryCache;
  try {
    const raw = sessionStorage.getItem(CACHE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && isValidRelacionesCache(parsed.data)) {
      memoryCache = parsed.data;
      return parsed.data;
    }
    sessionStorage.removeItem(CACHE_STORAGE_KEY);
  } catch {
    try {
      sessionStorage.removeItem(CACHE_STORAGE_KEY);
    } catch {
      // Ignore
    }
  }
  return null;
}

function saveCache(data: Record<string, RelacionConducesData[]>): void {
  memoryCache = data;
  try {
    sessionStorage.setItem(
      CACHE_STORAGE_KEY,
      JSON.stringify({ timestamp: Date.now(), data })
    );
  } catch {
    // Ignore quota errors; memoryCache still works
  }
}

// Helper para parsear fecha en formato dd/mm/yyyy o d/m/yyyy a YYYY-MM-DD
function parseFecha(fechaStr: unknown): string {
  if (!fechaStr || typeof fechaStr !== 'string') return '';
  const trimmed = fechaStr.trim();
  if (!trimmed || !trimmed.includes('/')) return trimmed;
  const parts = trimmed.split('/');
  if (parts.length !== 3) return trimmed;
  const [day, month, year] = parts;
  return `${year.trim()}-${month.trim().padStart(2, '0')}-${day.trim().padStart(2, '0')}`;
}

async function runInBatches<T>(
  tasks: (() => Promise<T>)[],
  batchSize: number
): Promise<T[]> {
  const results: T[] = [];
  for (let i = 0; i < tasks.length; i += batchSize) {
    const batch = tasks.slice(i, i + batchSize);
    const batchResults = await Promise.all(batch.map((fn) => fn()));
    results.push(...batchResults);
  }
  return results;
}

function buildGroupedRelaciones(
  allConduces: any[],
  relacionesMap: Map<string, { id: string; nombre: string; descripcion?: string }>,
  verifiedShipments: any[],
  enviadoLabMap: Map<string, { id?: string; enviado: boolean; fecha?: string; totalConduces?: number }>,
  incompleteByFechaRelacion: Map<string, IncompleteInfo>,
  incompleteByRelacion: Map<string, { fechaCarga: string; info: IncompleteInfo }[]>
): Record<string, RelacionConducesData[]> {
  const verifiedSet = new Set<string>();
  const noRecibidosSet = new Set<string>();

  for (let i = 0; i < verifiedShipments.length; i++) {
    const v = verifiedShipments[i];
    if (v.scan_type === 'conduce_nave') {
      verifiedSet.add(v.conduce_number);
    } else if (v.scan_type === 'conduce_no_recibido') {
      noRecibidosSet.add(v.conduce_number);
    }
  }

  const relacionesAgrupadas = new Map<
    string,
    {
      relacion: { id: string; nombre: string; descripcion?: string };
      laboratorio: string;
      conduces: string[];
      conducesRecibidos: string[];
      conducesNoRecibidos: string[];
      fechaCarga: string;
      region: Region;
    }
  >();

  for (let i = 0; i < allConduces.length; i++) {
    const conduce = allConduces[i];
    const relacionNombre = typeof conduce.relacion === 'string' ? conduce.relacion.trim() : '';
    if (!relacionNombre) continue;

    const relacionInfo = relacionesMap.get(relacionNombre) || {
      id: relacionNombre,
      nombre: relacionNombre,
      descripcion: `Relación ${relacionNombre}`,
    };

    const fechaCargaParsed = parseFecha(conduce.fecha_carga);
    const laboratorio = normalizeLaboratorioName(conduce.laboratorio);
    const key = `${fechaCargaParsed}-${laboratorio}-${relacionInfo.id}`;

    let rel = relacionesAgrupadas.get(key);
    if (!rel) {
      rel = {
        relacion: relacionInfo,
        laboratorio,
        conduces: [],
        conducesRecibidos: [],
        conducesNoRecibidos: [],
        fechaCarga: fechaCargaParsed,
        region: (conduce.region as Region) || 'Norte',
      };
      relacionesAgrupadas.set(key, rel);
    }

    const num = conduce.numero_conduce;
    rel.conduces.push(num);
    if (verifiedSet.has(num)) {
      rel.conducesRecibidos.push(num);
    }
    if (noRecibidosSet.has(num)) {
      rel.conducesNoRecibidos.push(num);
    }
  }

  const grouped: Record<string, RelacionConducesData[]> = {};
  const existingFechaRelKeys = new Set<string>(
    Array.from(relacionesAgrupadas.values()).map((r) => `${r.fechaCarga}-${r.relacion.id}`)
  );

  relacionesAgrupadas.forEach((rel, key) => {
    const fechaCarga = rel.fechaCarga;
    if (!grouped[fechaCarga]) {
      grouped[fechaCarga] = [];
    }

    const totalConduces = rel.conduces.length;
    const conducesRecibidos = rel.conducesRecibidos.length;
    const conducesNoRecibidos = rel.conducesNoRecibidos.length;
    const enviadoKey = `${fechaCarga}-${rel.relacion.id}`;
    const enviadoStatus = enviadoLabMap.get(enviadoKey);

    let incompleteInfo = incompleteByFechaRelacion.get(enviadoKey);
    if (!incompleteInfo) {
      const candidates = incompleteByRelacion.get(rel.relacion.id) || [];
      const unmatched = candidates.find(
        (c) => !existingFechaRelKeys.has(`${c.fechaCarga}-${rel.relacion.id}`)
      );
      if (unmatched) {
        incompleteInfo = unmatched.info;
      }
    }

    const conducesFaltantesCarga = incompleteInfo?.conducesFaltantes || [];
    const esIncompleta = Boolean(incompleteInfo?.esIncompleta || conducesFaltantesCarga.length > 0);
    const cantidadEsperada = incompleteInfo?.cantidadEsperada || enviadoStatus?.totalConduces;

    grouped[fechaCarga].push({
      id: key,
      relacionFechaId: enviadoStatus?.id,
      fecha: fechaCarga,
      laboratorio: rel.laboratorio,
      relacion: {
        id: rel.relacion.id,
        nombre: rel.relacion.nombre,
        descripcion: rel.relacion.descripcion,
      },
      totalConduces,
      conducesRecibidosNave: conducesRecibidos,
      conducesPendientesNave: totalConduces - conducesRecibidos - conducesNoRecibidos,
      conducesNoRecibidos,
      listaConduces: rel.conduces,
      conducesRecibidosLista: rel.conducesRecibidos,
      conducesNoRecibidosLista: rel.conducesNoRecibidos,
      conducesSinRelacion: [], // Loaded lazily in PendingConducesDialog per date & region
      completado: totalConduces > 0 && conducesRecibidos + conducesNoRecibidos === totalConduces,
      region: rel.region,
      enviadoLaboratorio: enviadoStatus?.enviado || false,
      fechaEnvioLaboratorio: enviadoStatus?.fecha,
      esIncompleta,
      conducesFaltantesCarga,
      cantidadEsperada,
      notaIncompleta: incompleteInfo?.nota,
    });
  });

  return grouped;
}

export function useControlConduces(user: User | null) {
  const initialCacheRef = useRef<Record<string, RelacionConducesData[]> | null | undefined>(undefined);
  if (initialCacheRef.current === undefined) {
    initialCacheRef.current = readInitialCache();
  }
  const initialCache = initialCacheRef.current;

  const [relacionesPorFecha, setRelacionesPorFecha] = useState<Record<string, RelacionConducesData[]>>(
    () => initialCache ?? {}
  );
  const [loading, setLoading] = useState<boolean>(() => !initialCache);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [scanResult, setScanResult] = useState<ScanResult | null>(null);

  const loadIdRef = useRef(0);
  const hasDataRef = useRef<boolean>(Boolean(initialCache && Object.keys(initialCache).length > 0));

  const loadRelacionesData = useCallback(async (showLoading = true) => {
    const currentLoadId = ++loadIdRef.current;

    try {
      if (showLoading && !hasDataRef.current) {
        setLoading(true);
      } else {
        setRefreshing(true);
      }

      // Phase 1: Execute all 5 initial queries in parallel (page 0 + exact counts in a single roundtrip)
      const [
        relacionesRes,
        relacionFechasRes,
        conducesPage0Res,
        verifiedPage0Res,
        incompleteControlRes,
      ] = await Promise.all([
        supabase
          .from('relaciones_conduces')
          .select('id, nombre, descripcion'),
        supabase
          .from('relacion_conduces_fechas')
          .select('id, relacion_id, fecha_carga, total_conduces, enviado_laboratorio, fecha_envio_laboratorio'),
        supabase
          .from('conduces')
          .select('numero_conduce, fecha_carga, relacion, region, laboratorio', { count: 'exact' })
          .not('relacion', 'is', null)
          .neq('relacion', '')
          .order('created_at', { ascending: false })
          .order('id', { ascending: false })
          .range(0, PAGE_SIZE - 1),
        supabase
          .from('verified_shipments')
          .select('conduce_number, scan_type', { count: 'exact' })
          .in('scan_type', ['conduce_nave', 'conduce_no_recibido'])
          .order('created_at', { ascending: false })
          .order('id', { ascending: false })
          .range(0, PAGE_SIZE - 1),
        supabase
          .from('control_conduces')
          .select('conduce_number, relacion_id, estado, notas, fecha_entrega')
          .in('estado', ['faltante_relacion', 'relacion_incompleta']),
      ]);

      if (currentLoadId !== loadIdRef.current) return;

      if (relacionesRes.error) throw relacionesRes.error;
      if (conducesPage0Res.error) throw conducesPage0Res.error;
      if (verifiedPage0Res.error) throw verifiedPage0Res.error;
      if (relacionFechasRes.error) {
        console.error('Error fetching relacion_conduces_fechas:', relacionFechasRes.error);
      }
      if (incompleteControlRes.error) {
        console.error('Error fetching incomplete control_conduces:', incompleteControlRes.error);
      }

      const relacionesMap = new Map<string, { id: string; nombre: string; descripcion?: string }>(
        relacionesRes.data?.map((r) => [
          r.nombre,
          { id: r.id, nombre: r.nombre, descripcion: r.descripcion || undefined },
        ]) || []
      );

      const enviadoLabMap = new Map<string, { id?: string; enviado: boolean; fecha?: string; totalConduces?: number }>();
      relacionFechasRes.data?.forEach((rf: any) => {
        const key = `${rf.fecha_carga}-${rf.relacion_id}`;
        enviadoLabMap.set(key, {
          id: rf.id,
          enviado: rf.enviado_laboratorio || false,
          fecha: rf.fecha_envio_laboratorio,
          totalConduces: rf.total_conduces || undefined,
        });
      });

      // Build incomplete relation & missing conduces lookup maps
      const incompleteByFechaRelacion = new Map<string, IncompleteInfo>();
      const incompleteByRelacion = new Map<string, { fechaCarga: string; info: IncompleteInfo }[]>();

      (incompleteControlRes.data || []).forEach((row: any) => {
        let meta: any = null;
        if (row.notas && typeof row.notas === 'string') {
          try {
            meta = JSON.parse(row.notas);
          } catch {
            meta = null;
          }
        }
        const fechaCarga =
          (meta?.fecha_carga && parseFecha(meta.fecha_carga)) ||
          (typeof row.fecha_entrega === 'string' ? row.fecha_entrega.split('T')[0] : '');
        const key = `${fechaCarga}-${row.relacion_id}`;
        let info = incompleteByFechaRelacion.get(key);
        if (!info) {
          info = {
            esIncompleta: true,
            conducesFaltantes: [],
            cantidadEsperada: typeof meta?.esperados === 'number' ? meta.esperados : undefined,
            nota: typeof meta?.nota === 'string' && meta.nota ? meta.nota : undefined,
          };
          incompleteByFechaRelacion.set(key, info);
          const list = incompleteByRelacion.get(row.relacion_id) || [];
          list.push({ fechaCarga, info });
          incompleteByRelacion.set(row.relacion_id, list);
        }
        if (
          row.estado === 'faltante_relacion' &&
          row.conduce_number &&
          !row.conduce_number.startsWith('__INCOMPLETA__') &&
          !info.conducesFaltantes.includes(row.conduce_number)
        ) {
          info.conducesFaltantes.push(row.conduce_number);
        }
        if (typeof meta?.esperados === 'number') {
          info.cantidadEsperada = Math.max(info.cantidadEsperada || 0, meta.esperados);
        }
        if (typeof meta?.nota === 'string' && meta.nota && !info.nota) {
          info.nota = meta.nota;
        }
      });

      const conducesPage0 = conducesPage0Res.data || [];
      const verifiedPage0 = verifiedPage0Res.data || [];
      const totalConduces = conducesPage0Res.count ?? conducesPage0.length;
      const totalVerified = verifiedPage0Res.count ?? verifiedPage0.length;

      const totalConducesPages = Math.ceil(totalConduces / PAGE_SIZE);
      const totalVerifiedPages = Math.ceil(totalVerified / PAGE_SIZE);
      const hasMorePages = totalConducesPages > 1 || totalVerifiedPages > 1;

      // Progressive first paint: show most recent relaciones immediately if we don't have cached data yet
      if (!hasDataRef.current && hasMorePages && conducesPage0.length > 0) {
        const partialGrouped = buildGroupedRelaciones(
          conducesPage0,
          relacionesMap,
          verifiedPage0,
          enviadoLabMap,
          incompleteByFechaRelacion,
          incompleteByRelacion
        );
        setRelacionesPorFecha(partialGrouped);
        hasDataRef.current = Object.keys(partialGrouped).length > 0;
        setLoading(false);
        setRefreshing(true);
      }

      let allConduces = conducesPage0;
      let allVerified = verifiedPage0;

      // Phase 2: Fetch any remaining pages in parallel batches
      if (hasMorePages) {
        const remainingConducesTasks: (() => Promise<any[]>)[] = [];
        for (let page = 1; page < totalConducesPages; page++) {
          const from = page * PAGE_SIZE;
          const to = from + PAGE_SIZE - 1;
          remainingConducesTasks.push(async () => {
            const { data, error } = await supabase
              .from('conduces')
              .select('numero_conduce, fecha_carga, relacion, region, laboratorio')
              .not('relacion', 'is', null)
              .neq('relacion', '')
              .order('created_at', { ascending: false })
              .order('id', { ascending: false })
              .range(from, to);
            if (error) throw error;
            return data || [];
          });
        }

        const remainingVerifiedTasks: (() => Promise<any[]>)[] = [];
        for (let page = 1; page < totalVerifiedPages; page++) {
          const from = page * PAGE_SIZE;
          const to = from + PAGE_SIZE - 1;
          remainingVerifiedTasks.push(async () => {
            const { data, error } = await supabase
              .from('verified_shipments')
              .select('conduce_number, scan_type')
              .in('scan_type', ['conduce_nave', 'conduce_no_recibido'])
              .order('created_at', { ascending: false })
              .order('id', { ascending: false })
              .range(from, to);
            if (error) throw error;
            return data || [];
          });
        }

        const [extraConducesPages, extraVerifiedPages] = await Promise.all([
          runInBatches(remainingConducesTasks, CONCURRENCY_LIMIT),
          runInBatches(remainingVerifiedTasks, CONCURRENCY_LIMIT),
        ]);

        if (currentLoadId !== loadIdRef.current) return;

        allConduces = conducesPage0.concat(...extraConducesPages);
        allVerified = verifiedPage0.concat(...extraVerifiedPages);
      }

      const grouped = buildGroupedRelaciones(
        allConduces,
        relacionesMap,
        allVerified,
        enviadoLabMap,
        incompleteByFechaRelacion,
        incompleteByRelacion
      );

      setRelacionesPorFecha(grouped);
      hasDataRef.current = Object.keys(grouped).length > 0;
      saveCache(grouped);
    } catch (error: any) {
      if (currentLoadId !== loadIdRef.current) return;
      console.error('Error loading relaciones:', error);
      toast.error('Error al cargar las relaciones');
    } finally {
      if (currentLoadId === loadIdRef.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, []);

  const handleScanConduce = async (conduceNumber: string) => {
    if (!conduceNumber.trim()) {
      toast.error('Ingrese un número de conduce válido');
      return;
    }

    setIsProcessing(true);

    try {
      // Consulta principal y verificación de nave en paralelo
      const [conduceResult, naveResult] = await Promise.all([
        supabase
          .from('conduces')
          .select('numero_conduce, relacion, fecha_carga, encomendado, region, laboratorio')
          .eq('numero_conduce', conduceNumber)
          .maybeSingle(),
        supabase
          .from('verified_shipments')
          .select('id')
          .eq('conduce_number', conduceNumber)
          .eq('scan_type', 'conduce_nave')
          .maybeSingle(),
      ]);

      if (conduceResult.error) throw conduceResult.error;

      const conduceData = conduceResult.data;

      if (!conduceData) {
        setScanResult({
          conduceNumber: conduceNumber,
          error: true,
          errorMessage: 'El conduce no existe en el sistema',
        });
        toast.error('Conduce no encontrado');
        setIsProcessing(false);
        return;
      }

      if (!conduceData.relacion) {
        setScanResult({
          conduceNumber: conduceNumber,
          error: true,
          errorMessage: 'El conduce no tiene relación asignada',
        });
        toast.error('Conduce no tiene relación asignada');
        setIsProcessing(false);
        return;
      }

      if (naveResult.data) {
        setScanResult({
          conduceNumber: conduceData.numero_conduce,
          fechaCarga: conduceData.fecha_carga,
          relacionNombre: conduceData.relacion,
          error: true,
          errorMessage: 'Este conduce ya fue recibido en la nave',
        });
        toast.warning('Este conduce ya fue recibido en la nave');
        setIsProcessing(false);
        return;
      }

      // MOSTRAR RESULTADO INMEDIATAMENTE
      setScanResult({
        conduceNumber: conduceData.numero_conduce,
        fechaCarga: conduceData.fecha_carga,
        relacionNombre: conduceData.relacion,
      });

      // Actualizar UI local y caché inmediatamente
      setRelacionesPorFecha((prevState) => {
        const newState = { ...prevState };
        const fechaCarga = parseFecha(conduceData.fecha_carga);

        if (newState[fechaCarga]) {
          const scannedLab = normalizeLaboratorioName(conduceData.laboratorio);
          newState[fechaCarga] = newState[fechaCarga].map((relacion) => {
            const sameRelacion = relacion.relacion.nombre === conduceData.relacion;
            const sameLab =
              !relacion.laboratorio ||
              normalizeLaboratorioName(relacion.laboratorio) === scannedLab;
            if (sameRelacion && sameLab) {
              const nuevosRecibidos = relacion.conducesRecibidosNave + 1;
              const nuevosPendientes = Math.max(0, relacion.conducesPendientesNave - 1);
              return {
                ...relacion,
                conducesRecibidosNave: nuevosRecibidos,
                conducesPendientesNave: nuevosPendientes,
                conducesRecibidosLista: [...relacion.conducesRecibidosLista, conduceNumber],
                completado:
                  relacion.totalConduces > 0 &&
                  nuevosRecibidos + relacion.conducesNoRecibidos >= relacion.totalConduces,
              };
            }
            return relacion;
          });
        }
        saveCache(newState);
        return newState;
      });

      toast.success('Conduce recibido correctamente');
      setIsProcessing(false);

      // OPERACIONES DE BD EN BACKGROUND (no bloquean UI)
      (async () => {
        try {
          await supabase.from('verified_shipments').insert({
            conduce_number: conduceNumber,
            scan_type: 'conduce_nave',
            encomendado: conduceData.encomendado || 'Sin asignar',
            user_id: user?.id,
            user_name: user ? `${user.nombre} ${user.apellido}` : null,
          });

          if (conduceData.relacion && conduceData.fecha_carga) {
            const fechaCarga = parseFecha(conduceData.fecha_carga);

            const { data: relacionData } = await supabase
              .from('relaciones_conduces')
              .select('id')
              .eq('nombre', conduceData.relacion)
              .maybeSingle();

            if (relacionData) {
              const { data: relacionFecha } = await supabase
                .from('relacion_conduces_fechas')
                .select('*')
                .eq('relacion_id', relacionData.id)
                .eq('fecha_carga', fechaCarga)
                .maybeSingle();

              if (relacionFecha) {
                const nuevaListaNave = [...(relacionFecha.conduces_entregados_nave_list || [])];
                if (!nuevaListaNave.includes(conduceNumber)) {
                  nuevaListaNave.push(conduceNumber);
                }
                const nuevosPendientes = relacionFecha.total_conduces - nuevaListaNave.length;

                await supabase
                  .from('relacion_conduces_fechas')
                  .update({
                    conduces_entregados_nave: nuevaListaNave.length,
                    conduces_entregados_nave_list: nuevaListaNave,
                    conduces_pendientes: nuevosPendientes,
                  })
                  .eq('id', relacionFecha.id);
              }
            }
          }
        } catch (bgError) {
          console.error('Error en actualización background:', bgError);
        }
      })();
    } catch (error: any) {
      console.error('Error scanning conduce:', error);
      toast.error('Error al procesar el escaneo');
      setIsProcessing(false);
    }
  };

  const refreshData = useCallback(
    (showRefreshing = false) => {
      loadRelacionesData(!showRefreshing);
    },
    [loadRelacionesData]
  );

  useEffect(() => {
    loadRelacionesData();
  }, [loadRelacionesData]);

  return {
    relacionesPorFecha,
    loading,
    refreshing,
    isProcessing,
    handleScanConduce,
    refreshData,
    scanResult,
  };
}
