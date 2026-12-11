import type { Cliente } from '@/types/cliente';
import { apiFetch } from '@/lib/apiClient';
import { encontrarProvinciaPorCiudad } from '@/constants/provinciasCiudades';

export interface ExtractedConduceData {
  laboratorio: string | null;
  numeroConduce: string;
  numeroFactura: string;
  cantidadBultos: number;
  cantidadBultosDetectada: boolean;
  fecha: string | null; // YYYY-MM-DD
  establecimiento: string;
  cliente: string;
  codigoCliente: string;
  direccion: string;
  ciudad: string;
  telefono: string;
  confianza: 'alta' | 'media' | 'baja';
}

export interface ExtractionResult {
  data: ExtractedConduceData;
  engine: 'gemini' | 'tesseract';
  fallbackReason?: string;
  previewUrl: string;
  rawText?: string;
}

export interface ClientMatchResult {
  cliente: Cliente | null;
  score: number;
  matchedBy: 'codigo' | 'establecimiento' | 'cliente' | 'none';
  candidates: Array<{ cliente: Cliente; score: number }>;
}

const STOPWORDS = new Set([
  'DE', 'DEL', 'LA', 'EL', 'LOS', 'LAS', 'Y', 'E', 'EN', 'AL', 'A', 'POR', 'CON',
  'SRL', 'EIRL', 'SA', 'SAS', 'CXA', 'INC', 'LTDA', 'CIA',
]);

const GENERIC_BUSINESS_WORDS = new Set([
  'FARMACIA', 'BOTICA', 'CLINICA', 'CENTRO', 'MEDICO', 'MEDICA',
  'DISTRIBUIDORA', 'DROGUERIA', 'HOSPITAL', 'LABORATORIO', 'SUPLEMENTOS',
]);

// Worker reutilizable para Tesseract en lotes de varias fotos
let tesseractWorkerPromise: Promise<any> | null = null;

async function getTesseractWorker() {
  if (!tesseractWorkerPromise) {
    tesseractWorkerPromise = (async () => {
      const { createWorker } = await import('tesseract.js');
      return createWorker('spa');
    })();
  }
  return tesseractWorkerPromise;
}

export async function terminateOcrWorker() {
  if (tesseractWorkerPromise) {
    try {
      const worker = await tesseractWorkerPromise;
      await worker.terminate();
    } catch {
      // ignorar errores de cierre
    } finally {
      tesseractWorkerPromise = null;
    }
  }
}

function loadImageElement(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(img);
    };
    img.onerror = (err) => {
      URL.revokeObjectURL(objectUrl);
      reject(err);
    };
    img.src = objectUrl;
  });
}

/**
 * Redimensiona y comprime la foto en el navegador para subirla rápido a /api/extract-conduce
 * y genera una miniatura ligera para la vista previa.
 */
async function prepareImageForUpload(file: File): Promise<{
  base64: string;
  mimeType: string;
  previewUrl: string;
  ocrCanvasDataUrl: string;
}> {
  const img = await loadImageElement(file);

  // 1. Versión optimizada para IA (máx 1600px)
  const maxDim = 1600;
  const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
  const width = Math.max(1, Math.round(img.width * scale));
  const height = Math.max(1, Math.round(img.height * scale));

  const mainCanvas = document.createElement('canvas');
  mainCanvas.width = width;
  mainCanvas.height = height;
  const mainCtx = mainCanvas.getContext('2d');
  if (!mainCtx) throw new Error('No se pudo inicializar el lienzo de imagen.');
  mainCtx.drawImage(img, 0, 0, width, height);
  const fullDataUrl = mainCanvas.toDataURL('image/jpeg', 0.86);

  // 2. Miniatura pequeña para UI (máx 260px)
  const thumbMax = 260;
  const thumbScale = Math.min(1, thumbMax / Math.max(img.width, img.height));
  const thumbCanvas = document.createElement('canvas');
  thumbCanvas.width = Math.max(1, Math.round(img.width * thumbScale));
  thumbCanvas.height = Math.max(1, Math.round(img.height * thumbScale));
  const thumbCtx = thumbCanvas.getContext('2d');
  thumbCtx?.drawImage(img, 0, 0, thumbCanvas.width, thumbCanvas.height);
  const previewUrl = thumbCanvas.toDataURL('image/jpeg', 0.72);

  // 3. Versión con mejora de contraste en escala de grises para OCR local (Tesseract)
  const ocrCanvas = document.createElement('canvas');
  ocrCanvas.width = width;
  ocrCanvas.height = height;
  const ocrCtx = ocrCanvas.getContext('2d');
  let ocrCanvasDataUrl = fullDataUrl;
  if (ocrCtx) {
    ocrCtx.drawImage(img, 0, 0, width, height);
    const imgData = ocrCtx.getImageData(0, 0, width, height);
    const pixels = imgData.data;

    // Calcular histograma de luminancia para estirar contraste (percentiles 5% - 95%)
    const hist = new Uint32Array(256);
    const totalPixels = width * height;
    for (let i = 0; i < pixels.length; i += 4) {
      const lum = Math.round(0.299 * pixels[i] + 0.587 * pixels[i + 1] + 0.114 * pixels[i + 2]);
      hist[lum]++;
    }

    let low = 0;
    let high = 255;
    let acc = 0;
    const lowThreshold = totalPixels * 0.04;
    const highThreshold = totalPixels * 0.96;
    for (let v = 0; v < 256; v++) {
      acc += hist[v];
      if (acc >= lowThreshold) {
        low = v;
        break;
      }
    }
    acc = 0;
    for (let v = 0; v < 256; v++) {
      acc += hist[v];
      if (acc >= highThreshold) {
        high = v;
        break;
      }
    }
    const range = Math.max(20, high - low);
    for (let i = 0; i < pixels.length; i += 4) {
      const lum = 0.299 * pixels[i] + 0.587 * pixels[i + 1] + 0.114 * pixels[i + 2];
      const stretched = Math.max(0, Math.min(255, Math.round(((lum - low) / range) * 255)));
      pixels[i] = stretched;
      pixels[i + 1] = stretched;
      pixels[i + 2] = stretched;
    }
    ocrCtx.putImageData(imgData, 0, 0);
    ocrCanvasDataUrl = ocrCanvas.toDataURL('image/png');
  }

  return {
    base64: fullDataUrl,
    mimeType: 'image/jpeg',
    previewUrl,
    ocrCanvasDataUrl,
  };
}

function normalizeDateIso(raw: string): string | null {
  const m = raw.match(/(\d{1,2})[\/\-.\s](\d{1,2})[\/\-.\s](20\d{2})/);
  if (!m) return null;
  const day = Number(m[1]);
  const month = Number(m[2]);
  const year = Number(m[3]);
  if (day < 1 || day > 31 || month < 1 || month > 12) return null;
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function cleanLineValue(raw: string): string {
  return raw
    .replace(/[|—_=]+/g, ' ')
    .replace(/\b(ORIGINAL|COPIA)\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeDocumentNumber(raw?: string | null): string {
  if (!raw) return '';
  return String(raw).trim().replace(/^0+(?=\d)/, '');
}

/**
 * Parser de texto OCR local optimizado para conduces de Fersuaz y laboratorios generales.
 */
export function parseOcrTextForConduce(rawText: string, laboratorioHint?: string): ExtractedConduceData {
  const text = rawText || '';
  const upper = text.toUpperCase();
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  // 1. Detectar laboratorio
  let laboratorio: string | null = null;
  if (
    upper.includes('FERSUAZ') ||
    /1030324\d{1,2}/.test(upper) ||
    upper.includes('809-573-4039') ||
    upper.includes('PEDRO A. RIVERA')
  ) {
    laboratorio = 'Fersuaz';
  } else if (upper.includes('TAAPHARMACEUTICA') || upper.includes('TAA PHARM')) {
    laboratorio = 'Taapharmaceutica';
  } else if (upper.includes('INNOVACION QUIMICA') || upper.includes('INNOVACIÓN QUÍMICA')) {
    laboratorio = 'Innovacion Quimica';
  } else if (upper.includes('KRISHPAR')) {
    laboratorio = 'Krishpar Care Dominicana';
  } else if (/\bLAM\b/.test(upper)) {
    laboratorio = 'LAM';
  } else if (laboratorioHint) {
    laboratorio = laboratorioHint;
  }

  // 2. Número de factura
  let numeroFactura = '';
  const facturaMatch = text.match(/FACTURA\s*(?:No\.?|N[°º]?|#|:)?\s*[:.\-]?\s*([A-Z0-9-]{4,14})/i);
  if (facturaMatch?.[1]) {
    numeroFactura = normalizeDocumentNumber(facturaMatch[1]);
  }

  // 3. Número de conduce
  let numeroConduce = '';
  const conducePatterns = [
    /(?:CONDUCE\s*(?:No\.?|N[°º]?|#|:)?)\s*[:.\-]?\s*(\d{5,12})/i,
    /N[UÚ]MERO\s*[:.\-]?\s*(\d{5,12})/i,
    /\b(808[01]\d{4})\b/,
    /\b(000\d{4,7})\b/,
  ];
  for (const pat of conducePatterns) {
    const m = text.match(pat);
    if (m?.[1]) {
      numeroConduce = normalizeDocumentNumber(m[1]);
      break;
    }
  }
  if (!numeroConduce && numeroFactura) {
    numeroConduce = numeroFactura;
  }
  if (!numeroFactura && numeroConduce) {
    numeroFactura = numeroConduce;
  }

  // 4. Cantidad de bultos
  let cantidadBultos = 1;
  let cantidadBultosDetectada = false;
  const bultosPatterns = [
    /cantidad\s+de\s+[\s_.\-]*(\d{1,3})[\s_.\-]*\s*bultos?/i,
    /(\d{1,3})\s*bultos?/i,
    /bultos?\s*[:.\-]?\s*(\d{1,3})/i,
  ];
  for (const pat of bultosPatterns) {
    const m = text.match(pat);
    if (m?.[1]) {
      const n = parseInt(m[1], 10);
      if (n >= 1 && n <= 999) {
        cantidadBultos = n;
        cantidadBultosDetectada = true;
        break;
      }
    }
  }

  // 5. Fecha (DD/MM/YYYY)
  let fecha: string | null = null;
  const dateMatches = text.match(/\b\d{1,2}[\/\-]\d{1,2}[\/\-]20\d{2}\b/g);
  if (dateMatches) {
    for (const candidate of dateMatches) {
      const iso = normalizeDateIso(candidate);
      if (iso) {
        fecha = iso;
        break;
      }
    }
  }

  // 6. Establecimiento / Farmacia
  let establecimiento = '';
  const estMatch = text.match(/(?:ESTABLECIMIENTO|ECIMIENT[OA]?|RAZ[OÓ]N\s*SOCIAL)\s*[:.\-—]*\s*([^\r\n]+)/i);
  if (estMatch?.[1]) {
    establecimiento = cleanLineValue(estMatch[1]);
  }
  if (!establecimiento || establecimiento.length < 4) {
    const farmLine = lines.find((l) => /\b(FARMACIA|BOTICA|CL[IÍ]NICA|DROGUER[IÍ]A|CENTRO\s+M[EÉ]DICO)\b/i.test(l));
    if (farmLine) {
      const idx = farmLine.search(/\b(FARMACIA|BOTICA|CL[IÍ]NICA|DROGUER[IÍ]A|CENTRO\s+M[EÉ]DICO)\b/i);
      establecimiento = cleanLineValue(farmLine.slice(Math.max(0, idx)));
    }
  }
  // Limpiar dígito suelto al final si Tesseract leyó "SRL" como "5"
  establecimiento = establecimiento.replace(/\s+\d$/, '').trim();

  // 7. Cliente
  let cliente = '';
  const clienteMatch = text.match(/CLIENTE\s*[:.\-—]+\s*([^\r\n]+)/i);
  if (clienteMatch?.[1]) {
    cliente = cleanLineValue(clienteMatch[1]);
  }

  // 8. Ciudad
  let ciudad = '';
  const ciudadMatch = text.match(/CIUDAD\s*[:.\-—]*\s*([A-ZÁÉÍÓÚÑ\s]{3,35})/i);
  if (ciudadMatch?.[1]) {
    ciudad = cleanLineValue(ciudadMatch[1].split(/\r?\n/)[0]);
  }

  // 9. Dirección
  let direccion = '';
  const dirMatch = text.match(/DIRECCI[OÓ]N\s*[:.\-—]*\s*([^\r\n]+)/i);
  if (dirMatch?.[1] && cleanLineValue(dirMatch[1]).length > 4) {
    direccion = cleanLineValue(dirMatch[1]);
  } else {
    const streetLine = lines.find((l) =>
      /\b(CALLE|C\/|AV\.?|AVENIDA|CARRETERA|AUTOPISTA|URB\.?|SECTOR|PRESA)\b/i.test(l) &&
      !/PEDRO\s+A\.?\s+RIVERA/i.test(l)
    );
    if (streetLine) {
      direccion = cleanLineValue(streetLine.replace(/^[A-Z]{2,5}\s*:\s*/i, ''));
    }
  }

  // 10. Teléfono del destinatario (excluyendo el de Fersuaz 809-573-4039)
  let telefono = '';
  const phones = text.match(/\b(809|829|849)[-\s.]?\d{3}[-\s.]?\d{4}\b/g) || [];
  for (const p of phones) {
    if (!p.includes('573-4039') && !p.includes('5734039')) {
      telefono = p.trim();
      break;
    }
  }

  // 11. Código de cliente (si existe y no es el RNC del laboratorio)
  let codigoCliente = '';
  const codMatch = text.match(/(?:C[OÓ]DIGO|COD\.?\s*CLIENTE)\s*[:.\-]?\s*(\d{4,10})/i);
  if (codMatch?.[1] && !codMatch[1].startsWith('1030324')) {
    codigoCliente = codMatch[1];
  }

  const hits = [numeroConduce, establecimiento || cliente, ciudad, cantidadBultosDetectada ? 'ok' : ''].filter(Boolean).length;
  const confianza: 'alta' | 'media' | 'baja' = hits >= 4 ? 'alta' : hits >= 2 ? 'media' : 'baja';

  return {
    laboratorio,
    numeroConduce,
    numeroFactura,
    cantidadBultos,
    cantidadBultosDetectada,
    fecha,
    establecimiento,
    cliente,
    codigoCliente,
    direccion,
    ciudad,
    telefono,
    confianza,
  };
}

/**
 * Extrae los datos de la foto de un conduce usando enfoque híbrido:
 * 1) Gemini Vision vía /api/extract-conduce (alta precisión)
 * 2) Respaldo automático a Tesseract.js local si no hay GEMINI_API_KEY o falla la red
 */
export async function extractConduceFromPhoto(
  file: File,
  laboratorioHint?: string
): Promise<ExtractionResult> {
  const prepared = await prepareImageForUpload(file);

  // Intento 1: Backend con Gemini Vision
  let fallbackReason: string | undefined;
  try {
    const res = await apiFetch('/api/extract-conduce', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        imageBase64: prepared.base64,
        mimeType: prepared.mimeType,
        laboratorioHint: laboratorioHint || '',
      }),
    });

    const payload = await res.json().catch(() => null);
    if (res.ok && payload?.ok && payload?.data) {
      const normalizedData: ExtractedConduceData = {
        ...(payload.data as ExtractedConduceData),
        numeroConduce: normalizeDocumentNumber(payload.data.numeroConduce),
        numeroFactura: normalizeDocumentNumber(payload.data.numeroFactura),
      };
      return {
        data: normalizedData,
        engine: 'gemini',
        previewUrl: prepared.previewUrl,
      };
    }

    fallbackReason = payload?.code === 'GEMINI_KEY_MISSING'
      ? 'GEMINI_KEY_MISSING'
      : (payload?.error || `HTTP ${res.status}`);
  } catch (err) {
    fallbackReason = err instanceof Error ? err.message : 'Error de red';
  }

  // Intento 2: Respaldo local con Tesseract.js
  const worker = await getTesseractWorker();
  const { data: { text } } = await worker.recognize(prepared.ocrCanvasDataUrl);
  const parsed = parseOcrTextForConduce(text, laboratorioHint);

  return {
    data: parsed,
    engine: 'tesseract',
    fallbackReason,
    previewUrl: prepared.previewUrl,
    rawText: text,
  };
}

// ============================================================================
// Emparejamiento inteligente de clientes
// ============================================================================

function normalizeText(input: string): string {
  return (input || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9\s]/g, ' ')
    .replace(/\bFARAMACIA\b/g, 'FARMACIA')
    .replace(/\bFAMACIA\b/g, 'FARMACIA')
    .replace(/\bFARM\.?\b/g, 'FARMACIA')
    .replace(/\bSTA\b/g, 'SANTA')
    .replace(/\bSTO\b/g, 'SANTO')
    .replace(/\bDR\b/g, 'DOCTOR')
    .replace(/\bDRA\b/g, 'DOCTORA')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Expands parenthetical aliases such as "FARMACIA CUSSIN (ANTIGUA FARMACIA DISLA)"
 * into candidate name variants so matching works against either the current or former name.
 */
function expandNameVariants(raw: string): string[] {
  const trimmed = (raw || '').trim();
  if (!trimmed) return [];

  const variants = new Set<string>([trimmed]);
  const parenRegex = /\(([^)]+)\)/g;
  let match: RegExpExecArray | null;
  let hasParens = false;

  while ((match = parenRegex.exec(trimmed)) !== null) {
    hasParens = true;
    const inner = match[1]
      .replace(/^\s*(ANTIGUA|ANTES|EX|ACTUALMENTE|CONOCIDA\s+COMO|ALIAS)\s+/i, '')
      .trim();
    if (inner.length >= 3) {
      variants.add(inner);
    }
  }

  if (hasParens) {
    const withoutParens = trimmed.replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();
    if (withoutParens.length >= 3) {
      variants.add(withoutParens);
    }
  }

  return Array.from(variants);
}

function computeBestVariantSimilarity(queryRaw: string, targetRaw: string): number {
  const qVariants = expandNameVariants(queryRaw);
  const tVariants = expandNameVariants(targetRaw);
  let best = 0;
  for (const qv of qVariants) {
    for (const tv of tVariants) {
      const s = computeNameSimilarity(qv, tv);
      if (s > best) best = s;
    }
  }
  return best;
}

function locationsMatch(
  extractedCiudadRaw: string,
  extractedDireccionRaw: string,
  clientCiudadRaw: string
): 'match' | 'mismatch' | 'unknown' {
  const normClientCity = normalizeText(clientCiudadRaw);
  if (!normClientCity) return 'unknown';

  const normExtractedCity = normalizeText(extractedCiudadRaw);
  const normExtractedDir = normalizeText(extractedDireccionRaw);
  if (!normExtractedCity && !normExtractedDir) return 'unknown';

  // Direct city/province substring match
  if (
    normExtractedCity &&
    (normClientCity.includes(normExtractedCity) || normExtractedCity.includes(normClientCity))
  ) {
    return 'match';
  }

  // Client city appears inside extracted address (e.g. client city "MOCA" in "... MOCA ..." while province is "ESPAILLAT")
  if (normExtractedDir && normClientCity.length >= 3 && normExtractedDir.includes(normClientCity)) {
    return 'match';
  }

  // Province-level equivalence (e.g. "MOCA" -> "Espaillat", "COTUI" -> "Sanchez Ramirez")
  if (normExtractedCity) {
    const clientProv = encontrarProvinciaPorCiudad(clientCiudadRaw);
    const extractedProv = encontrarProvinciaPorCiudad(extractedCiudadRaw);
    const normClientProv = clientProv ? normalizeText(clientProv) : '';
    const normExtractedProv = extractedProv ? normalizeText(extractedProv) : normExtractedCity;

    if (
      normClientProv &&
      normExtractedProv &&
      (normClientProv === normExtractedProv ||
        normClientProv.includes(normExtractedProv) ||
        normExtractedProv.includes(normClientProv))
    ) {
      return 'match';
    }
    return 'mismatch';
  }

  return 'unknown';
}

function extractWeightedTokens(normalized: string): Map<string, number> {
  const tokens = normalized.split(' ').filter((t) => t.length >= 2 && !STOPWORDS.has(t));
  const map = new Map<string, number>();
  for (const token of tokens) {
    const weight = GENERIC_BUSINESS_WORDS.has(token) ? 0.15 : 1.0;
    map.set(token, Math.max(map.get(token) || 0, weight));
  }
  return map;
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;

  const prev = new Array(b.length + 1);
  const curr = new Array(b.length + 1);
  for (let j = 0; j <= b.length; j++) prev[j] = j;

  for (let i = 1; i <= a.length; i++) {
    curr[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(curr[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= b.length; j++) prev[j] = curr[j];
  }
  return prev[b.length];
}

function tokensSimilar(a: string, b: string): boolean {
  if (a === b) return true;
  if (a.length >= 4 && b.length >= 4 && (a.startsWith(b) || b.startsWith(a))) return true;
  if (a.length >= 5 && b.length >= 5 && Math.abs(a.length - b.length) <= 1) {
    return levenshtein(a, b) <= 1;
  }
  return false;
}

function computeNameSimilarity(queryRaw: string, targetRaw: string): number {
  const qNorm = normalizeText(queryRaw);
  const tNorm = normalizeText(targetRaw);
  if (!qNorm || !tNorm) return 0;

  // Quitar sufijos legales para comparación exacta
  const stripLegal = (s: string) =>
    s.split(' ').filter((w) => !STOPWORDS.has(w)).join(' ');

  const qCore = stripLegal(qNorm);
  const tCore = stripLegal(tNorm);
  if (!qCore || !tCore) return 0;
  if (qCore === tCore) return 0.98;

  const qTokens = extractWeightedTokens(qNorm);
  const tTokens = extractWeightedTokens(tNorm);
  if (qTokens.size === 0 || tTokens.size === 0) return 0;

  let qTotalWeight = 0;
  let qMatchedWeight = 0;
  const tEntries = Array.from(tTokens.entries());

  for (const [qt, qw] of qTokens.entries()) {
    qTotalWeight += qw;
    if (tEntries.some(([tt]) => tokensSimilar(qt, tt))) {
      qMatchedWeight += qw;
    }
  }

  let tTotalWeight = 0;
  let tMatchedWeight = 0;
  const qEntries = Array.from(qTokens.entries());
  for (const [tt, tw] of tTokens.entries()) {
    tTotalWeight += tw;
    if (qEntries.some(([qt]) => tokensSimilar(tt, qt))) {
      tMatchedWeight += tw;
    }
  }

  if (qTotalWeight === 0 || tTotalWeight === 0) return 0;

  const precision = qMatchedWeight / qTotalWeight;
  const recall = tMatchedWeight / tTotalWeight;
  if (precision === 0 || recall === 0) return 0;

  // F1 ponderado (favorece coincidencia bidireccional de palabras distintivas)
  const f1 = (2 * precision * recall) / (precision + recall);
  return Math.min(0.96, f1);
}

export function matchClienteFromExtracted(
  extracted: ExtractedConduceData,
  clientes: Cliente[]
): ClientMatchResult {
  if (!Array.isArray(clientes) || clientes.length === 0) {
    return { cliente: null, score: 0, matchedBy: 'none', candidates: [] };
  }

  // 1. Coincidencia exacta por código / RNC
  if (extracted.codigoCliente) {
    const cleanCode = extracted.codigoCliente.replace(/[^A-Z0-9]/gi, '').toUpperCase();
    if (cleanCode.length >= 4) {
      const codeMatch = clientes.find((c) => {
        const num = (c.numeroCliente || '').replace(/[^A-Z0-9]/gi, '').toUpperCase();
        const rnc = (c.rnc || '').replace(/[^A-Z0-9]/gi, '').toUpperCase();
        return num === cleanCode || rnc === cleanCode;
      });
      if (codeMatch) {
        return {
          cliente: codeMatch,
          score: 1,
          matchedBy: 'codigo',
          candidates: [{ cliente: codeMatch, score: 1 }],
        };
      }
    }
  }

  const scored: Array<{ cliente: Cliente; score: number; matchedBy: 'establecimiento' | 'cliente' }> = [];

  for (const c of clientes) {
    if (!c?.razonSocial) continue;

    const estScore = extracted.establecimiento
      ? computeBestVariantSimilarity(extracted.establecimiento, c.razonSocial)
      : 0;
    const cliScore =
      extracted.cliente && extracted.cliente !== extracted.establecimiento
        ? computeBestVariantSimilarity(extracted.cliente, c.razonSocial)
        : 0;

    let bestScore = Math.max(estScore, cliScore);
    const matchedBy: 'establecimiento' | 'cliente' = estScore >= cliScore ? 'establecimiento' : 'cliente';

    if (bestScore < 0.35) continue;

    // Ajuste por ciudad / provincia / dirección cuando están presentes
    const locStatus = locationsMatch(extracted.ciudad, extracted.direccion, c.ciudad || '');
    if (locStatus === 'match') {
      bestScore = Math.min(0.99, bestScore + 0.08);
    } else if (locStatus === 'mismatch') {
      bestScore = Math.max(0, bestScore - 0.06);
    }

    scored.push({ cliente: c, score: bestScore, matchedBy });
  }

  scored.sort((a, b) => b.score - a.score);
  const topCandidates = scored.slice(0, 3).map(({ cliente, score }) => ({ cliente, score }));
  const best = scored[0];

  if (best && best.score >= 0.72) {
    return {
      cliente: best.cliente,
      score: best.score,
      matchedBy: best.matchedBy,
      candidates: topCandidates,
    };
  }

  return {
    cliente: null,
    score: best ? best.score : 0,
    matchedBy: 'none',
    candidates: topCandidates,
  };
}
