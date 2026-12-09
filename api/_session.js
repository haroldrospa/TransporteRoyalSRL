import crypto from 'crypto';
import { supabase } from './_supabase.js';

export const SESSION_COOKIE_NAME = 'royal_session';
export const MONITOREO_COOKIE_NAME = 'royal_monitoreo_access';
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 días
const MONITOREO_TTL_MS = 8 * 60 * 60 * 1000; // 8 horas

function getSessionSecret() {
  if (process.env.SESSION_SECRET && process.env.SESSION_SECRET.trim().length >= 16) {
    return process.env.SESSION_SECRET.trim();
  }

  // Fallback determinista solo en servidor (nunca expuesto al navegador)
  const seed = [
    process.env.NSWOX_PASS || '',
    process.env.NSWOX_EMAIL || '',
    process.env.SUPABASE_SERVICE_ROLE_KEY || '',
    process.env.VITE_SUPABASE_URL || '',
    'transporte-royal-flota-session-v1',
  ].join('|');

  return crypto.createHash('sha256').update(seed).digest('hex');
}

function toBase64Url(input) {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function fromBase64Url(input) {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (normalized.length % 4)) % 4;
  return Buffer.from(normalized + '='.repeat(padLen), 'base64').toString('utf8');
}

export function signSessionToken(user) {
  const now = Date.now();
  const payload = {
    uid: String(user.id),
    email: String(user.email || ''),
    nombre: String(user.nombre || ''),
    apellido: String(user.apellido || ''),
    nivel: Number(user.nivel) || 0,
    puesto: String(user.puesto || ''),
    iat: now,
    exp: now + SESSION_TTL_MS,
  };

  const encodedPayload = toBase64Url(JSON.stringify(payload));
  const signature = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encodedPayload)
    .digest('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');

  return `${encodedPayload}.${signature}`;
}

export function verifySessionToken(token) {
  if (!token || typeof token !== 'string') return null;

  const parts = token.split('.');
  if (parts.length !== 2) return null;

  const [encodedPayload, receivedSig] = parts;
  if (!encodedPayload || !receivedSig) return null;

  const expectedSig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encodedPayload)
    .digest('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');

  const receivedBuf = Buffer.from(receivedSig);
  const expectedBuf = Buffer.from(expectedSig);
  if (receivedBuf.length !== expectedBuf.length) return null;
  if (!crypto.timingSafeEqual(receivedBuf, expectedBuf)) return null;

  try {
    const payload = JSON.parse(fromBase64Url(encodedPayload));
    if (!payload || !payload.uid || !payload.exp) return null;
    if (Date.now() > Number(payload.exp)) return null;
    return payload;
  } catch {
    return null;
  }
}

export function parseCookies(cookieHeader) {
  const result = {};
  if (!cookieHeader || typeof cookieHeader !== 'string') return result;

  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (!key) continue;
    try {
      result[key] = decodeURIComponent(val);
    } catch {
      result[key] = val;
    }
  }
  return result;
}

export function isSecureRequest(req) {
  const proto = String(req.headers?.['x-forwarded-proto'] || '').toLowerCase();
  return proto === 'https' || Boolean(req.socket?.encrypted);
}

export function buildSessionCookie(token, secure) {
  const maxAgeSec = Math.floor(SESSION_TTL_MS / 1000);
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAgeSec}`,
  ];
  if (secure) parts.push('Secure');
  return parts.join('; ');
}

export function buildClearSessionCookie(secure) {
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=0',
  ];
  if (secure) parts.push('Secure');
  return parts.join('; ');
}

export function verifyAdminPin(inputPin) {
  if (typeof inputPin !== 'string') return false;
  const expectedPin = String(process.env.MONITOREO_ADMIN_PIN || '0849').trim();
  const receivedPin = inputPin.trim();
  if (!expectedPin || !receivedPin) return false;

  const a = Buffer.from(receivedPin, 'utf8');
  const b = Buffer.from(expectedPin, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function signMonitoreoToken(uid) {
  const now = Date.now();
  const payload = {
    scope: 'monitoreo',
    uid: String(uid || ''),
    iat: now,
    exp: now + MONITOREO_TTL_MS,
  };

  const encodedPayload = toBase64Url(JSON.stringify(payload));
  const signature = crypto
    .createHmac('sha256', getSessionSecret())
    .update(`monitoreo:${encodedPayload}`)
    .digest('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');

  return `${encodedPayload}.${signature}`;
}

export function verifyMonitoreoToken(token, expectedUid) {
  if (!token || typeof token !== 'string') return false;
  const parts = token.split('.');
  if (parts.length !== 2) return false;

  const [encodedPayload, receivedSig] = parts;
  if (!encodedPayload || !receivedSig) return false;

  const expectedSig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(`monitoreo:${encodedPayload}`)
    .digest('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');

  const receivedBuf = Buffer.from(receivedSig);
  const expectedBuf = Buffer.from(expectedSig);
  if (receivedBuf.length !== expectedBuf.length) return false;
  if (!crypto.timingSafeEqual(receivedBuf, expectedBuf)) return false;

  try {
    const payload = JSON.parse(fromBase64Url(encodedPayload));
    if (!payload || payload.scope !== 'monitoreo' || !payload.exp) return false;
    if (Date.now() > Number(payload.exp)) return false;
    if (expectedUid && String(payload.uid) !== String(expectedUid)) return false;
    return true;
  } catch {
    return false;
  }
}

export function isAllowedOrigin(origin) {
  if (!origin || typeof origin !== 'string') return false;
  const normalized = origin.trim().toLowerCase();
  if (
    normalized === 'https://transporteroyal.com' ||
    normalized === 'https://www.transporteroyal.com' ||
    normalized === 'https://transporteroyalsrl.vercel.app' ||
    normalized === 'https://localhost' ||
    normalized === 'http://localhost' ||
    normalized === 'capacitor://localhost'
  ) {
    return true;
  }
  return /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(normalized);
}

export function applyApiCors(req, res) {
  const origin = req.headers?.origin;
  if (origin && isAllowedOrigin(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    res.setHeader(
      'Access-Control-Allow-Headers',
      'Content-Type, Accept, Authorization, X-Monitoreo-Token, X-Requested-With, Cache-Control'
    );
  }
}

export function verifyMonitoreoAccess(req, expectedUid) {
  const cookies = parseCookies(req.headers?.cookie || '');
  const cookieToken = cookies[MONITOREO_COOKIE_NAME];
  if (cookieToken && verifyMonitoreoToken(cookieToken, expectedUid)) {
    return true;
  }

  const headerToken = req.headers?.['x-monitoreo-token'];
  if (typeof headerToken === 'string' && headerToken.trim()) {
    return verifyMonitoreoToken(headerToken.trim(), expectedUid);
  }

  return false;
}

export function buildMonitoreoCookie(token, secure) {
  // Cookie de sesión de navegador (se borra al cerrar el navegador o al expirar 8h)
  const parts = [
    `${MONITOREO_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
  ];
  if (secure) parts.push('Secure');
  return parts.join('; ');
}

export function buildClearMonitoreoCookie(secure) {
  const parts = [
    `${MONITOREO_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=0',
  ];
  if (secure) parts.push('Secure');
  return parts.join('; ');
}

/**
 * Verifica que la petición provenga de una sesión válida de Transporte Royal
 * (cookie HttpOnly firmada royal_session o Bearer token de Supabase Auth).
 */
export async function verifyRequestAuth(req) {
  // 1. Verificar cookie firmada HttpOnly emitida por /api/auth/session
  const cookies = parseCookies(req.headers?.cookie || '');
  const sessionCookie = cookies[SESSION_COOKIE_NAME];
  if (sessionCookie) {
    const payload = verifySessionToken(sessionCookie);
    if (payload) {
      return { authenticated: true, user: payload };
    }
  }

  // 2. Fallback: soportar Bearer token (sesión HMAC para app móvil nativa o JWT de Supabase Auth)
  const authHeader = req.headers?.authorization || '';
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token) {
      const hmacPayload = verifySessionToken(token);
      if (hmacPayload) {
        return { authenticated: true, user: hmacPayload };
      }

      try {
        const { data, error } = await supabase.auth.getUser(token);
        if (!error && data?.user) {
          return {
            authenticated: true,
            user: {
              uid: data.user.id,
              email: data.user.email || '',
            },
          };
        }
      } catch {
        // Ignorar y continuar a respuesta no autorizada
      }
    }
  }

  return { authenticated: false, user: null };
}
