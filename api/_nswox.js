const CACHE_TTL_MS = 10_000; // 10 segundos en memoria para no saturar NSWOX
const HISTORY_CACHE_TTL_MS = 30_000; // 30 segundos para historial del día
const REQUEST_TIMEOUT_MS = 12_000;
const HISTORY_TIMEOUT_MS = 25_000;

let cachedApiHash = null;
let cachedResult = null;
let inFlightPromise = null;
const historyCache = new Map();

function getNswoxConfig() {
  const url = (process.env.NSWOX_URL || '').trim().replace(/\/+$/, '');
  const email = (process.env.NSWOX_EMAIL || '').trim();
  const pass = process.env.NSWOX_PASS || '';

  if (!url || !email || !pass) {
    const err = new Error('NSWOX_CONFIG_MISSING');
    err.code = 'NSWOX_CONFIG_MISSING';
    throw err;
  }

  return { url, email, pass };
}

async function fetchWithTimeout(url, options = {}, timeoutMs = REQUEST_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      ...options,
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

async function loginNswox(config) {
  const body = new URLSearchParams({
    email: config.email,
    password: config.pass,
  });

  const response = await fetchWithTimeout(`${config.url}/api/login`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'application/json',
    },
    body: body.toString(),
  });

  const text = await response.text();
  if (!response.ok) {
    throw new Error(`NSWOX login HTTP ${response.status}`);
  }

  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('NSWOX login devolvió una respuesta no JSON');
  }

  if (data?.status !== 1 || typeof data?.user_api_hash !== 'string' || !data.user_api_hash.trim()) {
    throw new Error('NSWOX login rechazó las credenciales o no devolvió hash');
  }

  cachedApiHash = data.user_api_hash.trim();
  return cachedApiHash;
}

async function fetchRawDevices(config, hash) {
  const endpoint = `${config.url}/api/get_devices?lang=es&user_api_hash=${encodeURIComponent(hash)}`;
  const response = await fetchWithTimeout(endpoint, {
    method: 'GET',
    headers: {
      Accept: 'application/json',
    },
  });

  if (response.status === 401 || response.status === 403) {
    const err = new Error(`NSWOX get_devices auth error (${response.status})`);
    err.authFailed = true;
    throw err;
  }

  const text = await response.text();
  if (!response.ok) {
    throw new Error(`NSWOX get_devices HTTP ${response.status}`);
  }

  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('NSWOX get_devices devolvió contenido no JSON (posible HTML/sesión expirada)');
  }

  if (!Array.isArray(data)) {
    throw new Error('NSWOX get_devices devolvió un formato inesperado');
  }

  return data;
}

function cleanText(value) {
  if (value === null || value === undefined) return null;
  const str = String(value).trim();
  if (!str || str === '-' || str === '--' || str.toLowerCase() === 'n/a') {
    return null;
  }
  return str;
}

function normalizeEstado(rawOnline) {
  const val = String(rawOnline || '').trim().toLowerCase();
  if (val === 'online' || val === 'engine' || val === 'ack' || val === 'offline') {
    return val;
  }
  return 'offline';
}

function normalizeMotor(rawEngine) {
  if (typeof rawEngine === 'boolean') return rawEngine;
  if (rawEngine === 1 || rawEngine === '1' || rawEngine === 'true' || rawEngine === 'on') return true;
  if (rawEngine === 0 || rawEngine === '0' || rawEngine === 'false' || rawEngine === 'off') return false;
  return null;
}

function normalizeIsoTimestamp(timestamp) {
  const ts = Number(timestamp);
  if (!Number.isFinite(ts) || ts <= 0) return null;
  const ms = ts > 1e12 ? ts : ts * 1000;
  const date = new Date(ms);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function extractSensorsInfo(sensors) {
  const result = {
    ignicion: null,
    bateria: null,
    corriente: null,
    satelites: null,
  };
  if (!Array.isArray(sensors)) return result;

  for (const s of sensors) {
    if (!s || typeof s !== 'object') continue;
    const type = String(s.type || '').toLowerCase();
    const tag = String(s.tag_name || '').toLowerCase();
    const name = String(s.name || '').toLowerCase();
    const valStr = String(s.value ?? '').trim().toLowerCase();

    if (type === 'acc' || tag === 'ignition' || name.includes('ignici')) {
      const parsed = normalizeMotor(s.val ?? valStr);
      if (parsed !== null) result.ignicion = parsed;
    } else if (type === 'battery' || tag === 'batterylevel' || name === 'batería' || name === 'bateria') {
      const n = Number(s.val ?? String(s.value || '').replace(/[^\d.]/g, ''));
      if (Number.isFinite(n)) result.bateria = Math.max(0, Math.min(100, Math.round(n)));
    } else if (tag === 'charge' || name.includes('conexi') || name.includes('corriente')) {
      const parsed = normalizeMotor(s.val ?? valStr);
      if (parsed !== null) result.corriente = parsed;
    } else if (type === 'satellites' || tag === 'sat' || name.includes('sat')) {
      const n = Number(s.val ?? String(s.value || '').replace(/[^\d]/g, ''));
      if (Number.isFinite(n)) result.satelites = Math.max(0, Math.round(n));
    }
  }
  return result;
}

function normalizeTruck(item) {
  const lat = Number(item?.lat);
  const lng = Number(item?.lng);
  const speed = Number(item?.speed);
  const course = Number(item?.course);
  const totalDist = Number(item?.total_distance);
  const altitude = Number(item?.altitude);

  const choferDirecto = cleanText(item?.driver);
  const choferData =
    item?.driver_data && typeof item.driver_data === 'object'
      ? cleanText(item.driver_data.name || item.driver_data.driver)
      : null;

  const sensorInfo = extractSensorsInfo(item?.sensors);
  const motorDirect = normalizeMotor(item?.engine_status);
  const motor = motorDirect !== null ? motorDirect : sensorInfo.ignicion;

  return {
    id: item?.id ?? null,
    nombre: cleanText(item?.name) || `Unidad ${item?.id ?? ''}`.trim(),
    estado: normalizeEstado(item?.online),
    lat: Number.isFinite(lat) ? lat : null,
    lng: Number.isFinite(lng) ? lng : null,
    velocidad: Number.isFinite(speed) ? Math.max(0, Math.round(speed)) : 0,
    rumbo: Number.isFinite(course) ? ((course % 360) + 360) % 360 : 0,
    direccion: cleanText(item?.address),
    chofer: choferDirecto || choferData,
    detenido: cleanText(item?.stop_duration),
    motor,
    bateria: sensorInfo.bateria,
    corriente: sensorInfo.corriente,
    satelites: sensorInfo.satelites,
    odometroKm: Number.isFinite(totalDist) && totalDist >= 0 ? Math.round(totalDist) : null,
    altitud: Number.isFinite(altitude) ? Math.round(altitude) : null,
    placa: cleanText(item?.device_data?.plate_number),
    protocolo: cleanText(item?.protocol),
    actualizado: normalizeIsoTimestamp(item?.timestamp),
  };
}

function flattenGroups(groups) {
  const flattened = [];
  for (const group of groups) {
    if (group && Array.isArray(group.items)) {
      for (const item of group.items) {
        if (item && typeof item === 'object') {
          flattened.push(normalizeTruck(item));
        }
      }
    } else if (group && typeof group === 'object' && 'lat' in group && 'lng' in group) {
      flattened.push(normalizeTruck(group));
    }
  }
  return flattened;
}

async function fetchFreshFlota() {
  const config = getNswoxConfig();

  if (!cachedApiHash) {
    await loginNswox(config);
  }

  let rawGroups;
  try {
    rawGroups = await fetchRawDevices(config, cachedApiHash);
  } catch (firstErr) {
    // Borrar hash, volver a autenticar y reintentar UNA vez
    cachedApiHash = null;
    await loginNswox(config);
    rawGroups = await fetchRawDevices(config, cachedApiHash);
  }

  const camiones = flattenGroups(rawGroups);
  const payload = {
    camiones,
    total: camiones.length,
    actualizado: new Date().toISOString(),
  };

  cachedResult = {
    payload,
    fetchedAt: Date.now(),
  };

  return payload;
}

/**
 * Obtiene la flota desde NSWOX con caché corto en memoria (~10s)
 * y deduplicación de peticiones concurrentes.
 */
export async function getFlotaFromNswox() {
  const now = Date.now();
  if (cachedResult && now - cachedResult.fetchedAt < CACHE_TTL_MS) {
    return cachedResult.payload;
  }

  if (!inFlightPromise) {
    inFlightPromise = fetchFreshFlota().finally(() => {
      inFlightPromise = null;
    });
  }

  return inFlightPromise;
}

function approxDistanceMeters(lat1, lng1, lat2, lng2) {
  const rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * 111_320;
  const dLng = (lng2 - lng1) * 111_320 * Math.cos(((lat1 + lat2) / 2) * rad);
  return Math.hypot(dLat, dLng);
}

function parseDurationSeconds(durStr) {
  if (!durStr || typeof durStr !== 'string') return 0;
  let total = 0;
  const h = durStr.match(/(\d+)\s*h/i);
  const m = durStr.match(/(\d+)\s*min/i);
  const s = durStr.match(/(\d+)\s*s/i);
  if (h) total += Number(h[1]) * 3600;
  if (m) total += Number(m[1]) * 60;
  if (s) total += Number(s[1]);
  return total;
}

async function fetchRawHistory(config, hash, deviceId, dateStr) {
  const params = new URLSearchParams({
    lang: 'es',
    user_api_hash: hash,
    device_id: String(deviceId),
    from_date: dateStr,
    from_time: '00:00',
    to_date: dateStr,
    to_time: '23:59',
  });
  const endpoint = `${config.url}/api/get_history?${params.toString()}`;
  const response = await fetchWithTimeout(
    endpoint,
    {
      method: 'GET',
      headers: { Accept: 'application/json' },
    },
    HISTORY_TIMEOUT_MS
  );

  if (response.status === 401 || response.status === 403) {
    const err = new Error(`NSWOX get_history auth error (${response.status})`);
    err.authFailed = true;
    throw err;
  }

  const text = await response.text();
  if (!response.ok) {
    throw new Error(`NSWOX get_history HTTP ${response.status}`);
  }

  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('NSWOX get_history devolvió contenido no JSON');
  }

  return data;
}

function normalizeHistoryResponse(raw, deviceId, dateStr) {
  const segments = Array.isArray(raw?.items) ? raw.items : [];
  const rawPoints = [];
  const paradas = [];

  for (const seg of segments) {
    if (!seg || typeof seg !== 'object') continue;
    const subItems = Array.isArray(seg.items) ? seg.items : [];

    // Extraer paradas (status === 2 = stop)
    if (Number(seg.status) === 2 && subItems.length > 0) {
      const firstPt = subItems[0];
      const lastPt = subItems[subItems.length - 1];
      const lat = Number(firstPt?.lat ?? firstPt?.latitude);
      const lng = Number(firstPt?.lng ?? firstPt?.longitude);
      const durStr = cleanText(seg.time) || '';
      const durSec = parseDurationSeconds(durStr);

      if (Number.isFinite(lat) && Number.isFinite(lng) && (lat !== 0 || lng !== 0)) {
        paradas.push({
          lat,
          lng,
          inicio: cleanText(firstPt?.raw_time) || cleanText(seg.raw_time) || null,
          fin: cleanText(lastPt?.raw_time) || null,
          horaMostrar: cleanText(seg.show) || cleanText(firstPt?.time) || null,
          duracion: durStr || null,
          duracionSegundos: durSec,
        });
      }
    }

    for (const pt of subItems) {
      const lat = Number(pt?.lat ?? pt?.latitude);
      const lng = Number(pt?.lng ?? pt?.longitude);
      if (!Number.isFinite(lat) || !Number.isFinite(lng) || (lat === 0 && lng === 0)) {
        continue;
      }
      const speed = Number(pt?.speed);
      const course = Number(pt?.course);
      rawPoints.push({
        lat,
        lng,
        velocidad: Number.isFinite(speed) ? Math.max(0, Math.round(speed)) : 0,
        rumbo: Number.isFinite(course) ? ((course % 360) + 360) % 360 : 0,
        tiempo: cleanText(pt?.raw_time) || null,
        horaMostrar: cleanText(pt?.time) || null,
      });
    }
  }

  // Simplificar puntos GPS para mantener una respuesta rápida y ligera (~20-40KB)
  const puntos = [];
  const MIN_STEP_METERS = 30;
  for (let i = 0; i < rawPoints.length; i++) {
    const pt = rawPoints[i];
    if (i === 0 || i === rawPoints.length - 1) {
      puntos.push(pt);
      continue;
    }
    const prev = puntos[puntos.length - 1];
    const dist = approxDistanceMeters(prev.lat, prev.lng, pt.lat, pt.lng);
    if (dist >= MIN_STEP_METERS) {
      puntos.push(pt);
    }
  }

  // Si aún excede 1,200 puntos (rutas muy largas), muestrear uniformemente preservando extremos
  let finalPuntos = puntos;
  const MAX_POINTS = 1200;
  if (puntos.length > MAX_POINTS) {
    const step = (puntos.length - 1) / (MAX_POINTS - 1);
    finalPuntos = [];
    for (let i = 0; i < MAX_POINTS; i++) {
      finalPuntos.push(puntos[Math.round(i * step)]);
    }
  }

  // Identificar punto real de salida (primer punto con movimiento > 3 km/h) y último punto con movimiento/registro
  const firstMovingPt = finalPuntos.find((p) => p.velocidad > 3) || finalPuntos[0] || null;
  let lastMovingPt = finalPuntos.length > 0 ? finalPuntos[finalPuntos.length - 1] : null;
  for (let i = finalPuntos.length - 1; i >= 0; i--) {
    if (finalPuntos[i].velocidad > 3) {
      lastMovingPt = finalPuntos[i];
      break;
    }
  }

  return {
    deviceId: Number(deviceId) || deviceId,
    fecha: dateStr,
    resumen: {
      distancia: cleanText(raw?.distance_sum) || '0 Km',
      velocidadMaxima: cleanText(raw?.top_speed) || '0 kph',
      tiempoMovimiento: cleanText(raw?.move_duration) || '0s',
      tiempoDetenido: cleanText(raw?.stop_duration) || '0s',
      totalPuntosOriginales: rawPoints.length,
      totalPuntos: finalPuntos.length,
      totalParadas: paradas.length,
    },
    inicio: firstMovingPt,
    fin: lastMovingPt,
    puntos: finalPuntos,
    paradas,
    actualizado: new Date().toISOString(),
  };
}

/**
 * Obtiene el recorrido GPS diario (trayecto + paradas + métricas) de un dispositivo desde NSWOX.
 */
export async function getRecorridoFromNswox(deviceId, dateStr) {
  const cleanId = String(deviceId || '').trim();
  const cleanDate = String(dateStr || '').trim();
  if (!cleanId) {
    throw new Error('Falta device_id');
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanDate)) {
    throw new Error('Formato de fecha inválido (use YYYY-MM-DD)');
  }

  const cacheKey = `${cleanId}:${cleanDate}`;
  const cached = historyCache.get(cacheKey);
  if (cached && Date.now() - cached.fetchedAt < HISTORY_CACHE_TTL_MS) {
    return cached.payload;
  }

  const config = getNswoxConfig();
  if (!cachedApiHash) {
    await loginNswox(config);
  }

  let raw;
  try {
    raw = await fetchRawHistory(config, cachedApiHash, cleanId, cleanDate);
  } catch {
    cachedApiHash = null;
    await loginNswox(config);
    raw = await fetchRawHistory(config, cachedApiHash, cleanId, cleanDate);
  }

  const payload = normalizeHistoryResponse(raw, cleanId, cleanDate);
  historyCache.set(cacheKey, { payload, fetchedAt: Date.now() });

  // Limitar tamaño de caché en memoria
  if (historyCache.size > 40) {
    const oldestKey = historyCache.keys().next().value;
    if (oldestKey) historyCache.delete(oldestKey);
  }

  return payload;
}
