import { applyApiCors } from './_session.js';

const LABORATORIOS_VALIDOS = [
  'Fersuaz',
  'Taapharmaceutica',
  'Innovacion Quimica',
  'Krishpar Care Dominicana',
  'LAM',
];

const MAX_BASE64_LENGTH = 8_500_000; // ~6.3 MB binarios

function normalizeLaboratorio(raw) {
  if (!raw || typeof raw !== 'string') return null;
  const clean = raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

  if (!clean) return null;
  if (clean.includes('fersuaz')) return 'Fersuaz';
  if (clean.includes('taa') || clean.includes('pharmaceutica')) return 'Taapharmaceutica';
  if (clean.includes('innovacion') || clean.includes('quimica')) return 'Innovacion Quimica';
  if (clean.includes('krishpar')) return 'Krishpar Care Dominicana';
  if (clean === 'lam' || clean.includes('laboratorio lam') || clean.includes('lab lam')) return 'LAM';

  const exact = LABORATORIOS_VALIDOS.find((lab) => lab.toLowerCase() === clean);
  return exact || null;
}

function normalizeDateToIso(raw) {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();

  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return trimmed;
  }

  // DD/MM/YYYY o DD-MM-YYYY (formato estándar en República Dominicana)
  const dmy = trimmed.match(/^(\d{1,2})[\/\-.\s](\d{1,2})[\/\-.\s](\d{2,4})$/);
  if (dmy) {
    const day = Number(dmy[1]);
    const month = Number(dmy[2]);
    let year = Number(dmy[3]);
    if (year < 100) year += 2000;

    if (day >= 1 && day <= 31 && month >= 1 && month <= 12 && year >= 2000 && year <= 2100) {
      return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }

  return null;
}

function cleanString(val) {
  if (val === null || val === undefined) return '';
  return String(val).replace(/\s+/g, ' ').trim();
}

function normalizeDocumentNumber(val) {
  const cleaned = cleanString(val);
  if (!cleaned) return '';
  return cleaned.replace(/^0+(?=\d)/, '');
}

function parsePositiveInt(val) {
  if (val === null || val === undefined || val === '') return null;
  const num = parseInt(String(val).replace(/[^\d]/g, ''), 10);
  if (!Number.isFinite(num) || num < 1 || num > 9999) return null;
  return num;
}

function buildPrompt(laboratorioHint) {
  const hintLine = laboratorioHint
    ? `El usuario tiene seleccionado actualmente el laboratorio "${laboratorioHint}", pero verifica el encabezado/logo del documento por si corresponde a otro.`
    : 'Identifica el laboratorio emisor según el encabezado o logo del documento.';

  return [
    'Eres un sistema experto en extracción de datos de conduces de entrega farmacéuticos en República Dominicana.',
    hintLine,
    '',
    'Analiza la imagen del conduce y devuelve EXCLUSIVAMENTE un objeto JSON válido con esta estructura exacta (sin markdown ni texto extra):',
    '{',
    '  "laboratorio": "Fersuaz" | "Taapharmaceutica" | "Innovacion Quimica" | "Krishpar Care Dominicana" | "LAM" | null,',
    '  "numeroConduce": "string o null (ej: 17160, del cuadro CONDUCE -> NUMERO; elimina ceros a la izquierda)",',
    '  "numeroFactura": "string o null (ej: 17160, del campo FACTURA No; elimina ceros a la izquierda)",',
    '  "cantidadBultos": "number entero >= 1 o null (ej: 1 en \'cantidad de ___1___ bultos\')",',
    '  "fecha": "YYYY-MM-DD o null (en República Dominicana las fechas impresas como 04/12/2026 son DD/MM/AAAA -> 2026-12-04)",',
    '  "establecimiento": "string o null (nombre comercial de la farmacia/negocio, ej: FARMACIA LEONARDO FERNANDEZ SRL)",',
    '  "cliente": "string o null (nombre del campo CLIENTE si es distinto al establecimiento, ej: CIRIACA LEONARDO F. DE TAVAREZ)",',
    '  "codigoCliente": "string o null (código de cliente o RNC del destinatario si aparece; NO el RNC del laboratorio emisor)",',
    '  "direccion": "string o null (dirección de entrega del destinatario, NO la del laboratorio emisor)",',
    '  "ciudad": "string o null (ciudad del destinatario, ej: LA VEGA)",',
    '  "telefono": "string o null (teléfono del destinatario si aparece)",',
    '  "confianza": "alta" | "media" | "baja"',
    '}',
    '',
    'Reglas importantes:',
    '- En conduces de FERSUAZ: el cuadro superior derecho dice CONDUCE con FECHA (DD/MM/AAAA) y NUMERO. La frase "He recibido de esta compañía la cantidad de X bultos" indica cantidadBultos. CLIENTE es la persona y ESTABLECIMIENTO es la farmacia/razón social.',
    '- No inventes valores ilegibles: si un campo no es visible o legible, usa null.',
    '- Si el número de conduce está vacío pero aparece claramente FACTURA No, deja numeroConduce en null (o usa el número del cuadro CONDUCE si existe).',
    '- No confundas la dirección/RNC del encabezado del laboratorio emisor con la dirección/RNC del cliente.',
  ].join('\n');
}

function extractJsonFromText(text) {
  if (!text || typeof text !== 'string') return null;
  const trimmed = text.trim();
  try {
    return JSON.parse(trimmed);
  } catch {
    const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fenced && fenced[1]) {
      try {
        return JSON.parse(fenced[1].trim());
      } catch {
        // continuar
      }
    }
    const braceStart = trimmed.indexOf('{');
    const braceEnd = trimmed.lastIndexOf('}');
    if (braceStart !== -1 && braceEnd > braceStart) {
      try {
        return JSON.parse(trimmed.slice(braceStart, braceEnd + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
}

export default async function handler(req, res) {
  applyApiCors(req, res);
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');

  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Método no permitido' });
  }

  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    return res.status(503).json({
      ok: false,
      code: 'GEMINI_KEY_MISSING',
      error: 'GEMINI_API_KEY no está configurada en el servidor.',
    });
  }

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
    const rawImage = typeof body.imageBase64 === 'string' ? body.imageBase64 : '';
    const laboratorioHint = typeof body.laboratorioHint === 'string' ? body.laboratorioHint : '';

    if (!rawImage) {
      return res.status(400).json({ ok: false, error: 'No se recibió ninguna imagen.' });
    }

    let mimeType = typeof body.mimeType === 'string' && body.mimeType.startsWith('image/')
      ? body.mimeType
      : 'image/jpeg';
    let base64Data = rawImage.trim();

    const dataUrlMatch = base64Data.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/s);
    if (dataUrlMatch) {
      mimeType = dataUrlMatch[1];
      base64Data = dataUrlMatch[2];
    }

    if (base64Data.length > MAX_BASE64_LENGTH) {
      return res.status(413).json({
        ok: false,
        error: 'La imagen es demasiado grande. Intenta comprimirla antes de subir.',
      });
    }

    const model = (process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite').trim();
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

    const geminiPayload = {
      contents: [
        {
          parts: [
            { text: buildPrompt(laboratorioHint) },
            {
              inline_data: {
                mime_type: mimeType,
                data: base64Data,
              },
            },
          ],
        },
      ],
      generationConfig: {
        temperature: 0.1,
        responseMimeType: 'application/json',
      },
    };

    const geminiRes = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(geminiPayload),
    });

    if (!geminiRes.ok) {
      const errText = await geminiRes.text().catch(() => '');
      console.error(`[api/extract-conduce] Gemini HTTP ${geminiRes.status}:`, errText.slice(0, 400));
      return res.status(502).json({
        ok: false,
        code: 'GEMINI_API_ERROR',
        error: `Error consultando Gemini Vision (${geminiRes.status}).`,
      });
    }

    const geminiJson = await geminiRes.json();
    const candidateText =
      geminiJson?.candidates?.[0]?.content?.parts
        ?.map((p) => p?.text || '')
        .join('\n') || '';

    const parsed = extractJsonFromText(candidateText);
    if (!parsed || typeof parsed !== 'object') {
      console.error('[api/extract-conduce] Respuesta no parseable:', candidateText.slice(0, 300));
      return res.status(502).json({
        ok: false,
        code: 'GEMINI_PARSE_ERROR',
        error: 'No se pudo interpretar la respuesta estructurada de Gemini.',
      });
    }

    const numeroConduce = normalizeDocumentNumber(parsed.numeroConduce);
    const numeroFactura = normalizeDocumentNumber(parsed.numeroFactura);
    const cantidadBultos = parsePositiveInt(parsed.cantidadBultos);
    const fecha = normalizeDateToIso(parsed.fecha);
    const establecimiento = cleanString(parsed.establecimiento);
    const cliente = cleanString(parsed.cliente);
    const codigoCliente = cleanString(parsed.codigoCliente);
    const direccion = cleanString(parsed.direccion);
    const ciudad = cleanString(parsed.ciudad);
    const telefono = cleanString(parsed.telefono);
    const laboratorio = normalizeLaboratorio(parsed.laboratorio);
    const confianza = ['alta', 'media', 'baja'].includes(parsed.confianza) ? parsed.confianza : 'media';

    return res.status(200).json({
      ok: true,
      engine: 'gemini',
      model,
      data: {
        laboratorio,
        numeroConduce: numeroConduce || numeroFactura || '',
        numeroFactura: numeroFactura || numeroConduce || '',
        cantidadBultos: cantidadBultos ?? 1,
        cantidadBultosDetectada: cantidadBultos !== null,
        fecha,
        establecimiento,
        cliente,
        codigoCliente,
        direccion,
        ciudad,
        telefono,
        confianza,
      },
    });
  } catch (err) {
    console.error('[api/extract-conduce] Error inesperado:', err?.message || err);
    return res.status(500).json({
      ok: false,
      code: 'INTERNAL_ERROR',
      error: 'Error interno procesando la imagen del conduce.',
    });
  }
}
