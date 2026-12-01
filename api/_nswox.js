const CACHE_TTL_MS = 10_000; // 10 segundos en memoria para no saturar NSWOX
const REQUEST_TIMEOUT_MS = 12_000;

let cachedApiHash = null;
let cachedResult = null;
let inFlightPromise = null;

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

async function fetchWithTimeout(url, options = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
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

function normalizeTruck(item) {
  const lat = Number(item?.lat);
  const lng = Number(item?.lng);
  const speed = Number(item?.speed);
  const course = Number(item?.course);

  const choferDirecto = cleanText(item?.driver);
  const choferData =
    item?.driver_data && typeof item.driver_data === 'object'
      ? cleanText(item.driver_data.name || item.driver_data.driver)
      : null;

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
    motor: normalizeMotor(item?.engine_status),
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
