import { Capacitor } from '@capacitor/core';

const DEFAULT_NATIVE_API_BASE_URL = 'https://transporteroyal.com';
const NATIVE_SESSION_TOKEN_KEY = 'royal_native_session_token';
const NATIVE_MONITOREO_TOKEN_KEY = 'royal_native_monitoreo_token';

export function isNativePlatform(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

export function getApiBaseUrl(): string {
  const configured = (import.meta.env.VITE_API_BASE_URL || '').trim().replace(/\/+$/, '');
  if (configured) {
    return configured;
  }
  return isNativePlatform() ? DEFAULT_NATIVE_API_BASE_URL : '';
}

export function getApiUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) {
    return path;
  }
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const baseUrl = getApiBaseUrl();
  return baseUrl ? `${baseUrl}${normalizedPath}` : normalizedPath;
}

export function setNativeSessionToken(token: string | null | undefined): void {
  if (typeof window === 'undefined') return;
  try {
    if (token && token.trim()) {
      localStorage.setItem(NATIVE_SESSION_TOKEN_KEY, token.trim());
    } else {
      localStorage.removeItem(NATIVE_SESSION_TOKEN_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

export function clearNativeSessionToken(): void {
  setNativeSessionToken(null);
  clearNativeMonitoreoToken();
}

export function setNativeMonitoreoToken(token: string | null | undefined): void {
  if (typeof window === 'undefined') return;
  try {
    if (token && token.trim()) {
      localStorage.setItem(NATIVE_MONITOREO_TOKEN_KEY, token.trim());
    } else {
      localStorage.removeItem(NATIVE_MONITOREO_TOKEN_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

export function clearNativeMonitoreoToken(): void {
  setNativeMonitoreoToken(null);
}

function getStoredToken(key: string): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

/**
 * Wrapper de fetch para rutas /api/*.
 * - En web: mantiene llamadas relativas /api/* con cookies HttpOnly.
 * - En app nativa Android (Capacitor): apunta automáticamente a https://transporteroyal.com
 *   y adjunta tokens de sesión firmados como respaldo a las cookies.
 */
export async function apiFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const url = getApiUrl(path);
  const headers = new Headers(init.headers || {});

  if (isNativePlatform()) {
    const sessionToken = getStoredToken(NATIVE_SESSION_TOKEN_KEY);
    if (sessionToken && !headers.has('Authorization')) {
      headers.set('Authorization', `Bearer ${sessionToken}`);
    }

    const monitoreoToken = getStoredToken(NATIVE_MONITOREO_TOKEN_KEY);
    if (monitoreoToken && !headers.has('X-Monitoreo-Token')) {
      headers.set('X-Monitoreo-Token', monitoreoToken);
    }
  }

  return fetch(url, {
    ...init,
    headers,
  });
}
