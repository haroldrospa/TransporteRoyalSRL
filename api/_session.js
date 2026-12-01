import crypto from 'crypto';
import { supabase } from './_supabase.js';

export const SESSION_COOKIE_NAME = 'royal_session';
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 días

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

  // 2. Fallback: soportar Bearer JWT de Supabase Auth si se enviara
  const authHeader = req.headers?.authorization || '';
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token) {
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
