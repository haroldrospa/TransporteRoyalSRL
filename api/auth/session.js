import { supabase } from '../_supabase.js';
import {
  signSessionToken,
  buildSessionCookie,
  buildClearSessionCookie,
  buildClearMonitoreoCookie,
  isSecureRequest,
  verifyRequestAuth,
  applyApiCors,
} from '../_session.js';

function parseBody(req) {
  if (!req.body) return {};
  if (typeof req.body === 'string') {
    try {
      return JSON.parse(req.body);
    } catch {
      return {};
    }
  }
  return req.body;
}

export default async function handler(req, res) {
  applyApiCors(req, res);
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');

  const secure = isSecureRequest(req);

  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }

  if (req.method === 'GET') {
    const auth = await verifyRequestAuth(req);
    if (!auth.authenticated) {
      return res.status(401).json({ authenticated: false });
    }
    return res.status(200).json({ authenticated: true, user: auth.user });
  }

  if (req.method === 'DELETE') {
    res.setHeader('Set-Cookie', [
      buildClearSessionCookie(secure),
      buildClearMonitoreoCookie(secure),
    ]);
    return res.status(200).json({ ok: true });
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Método no permitido' });
  }

  try {
    const { email, password } = parseBody(req);
    const trimmedEmail = typeof email === 'string' ? email.trim() : '';

    if (!trimmedEmail || typeof password !== 'string' || !password) {
      return res.status(400).json({ error: 'Correo y contraseña requeridos' });
    }

    let { data, error } = await supabase
      .rpc('check_user_credentials', {
        email_param: trimmedEmail,
        password_param: password,
      })
      .maybeSingle();

    // Mantener el mismo fallback de cuenta demo que existe en AuthContext.tsx
    if (
      !data &&
      (trimmedEmail.toLowerCase().includes('demo@transroyal.com') ||
        trimmedEmail.toLowerCase().includes('demo@transporteroyal.com'))
    ) {
      const altPassword = password === 'demo123' ? 'demo' : password === 'demo' ? 'demo123' : 'demo';
      const altResult = await supabase
        .rpc('check_user_credentials', {
          email_param: trimmedEmail,
          password_param: altPassword,
        })
        .maybeSingle();
      if (altResult.data) {
        data = altResult.data;
        error = null;
      }
    }

    if (error) {
      console.error('[api/auth/session] Error Supabase RPC:', error.message);
      return res.status(500).json({ error: `Error al autenticar: ${error.message}` });
    }

    if (!data) {
      return res.status(401).json({ error: 'Credenciales incorrectas' });
    }

    const token = signSessionToken(data);
    res.setHeader('Set-Cookie', buildSessionCookie(token, secure));
    return res.status(200).json({ user: data, sessionToken: token });
  } catch (err) {
    console.error('[api/auth/session] Error inesperado:', err?.message || 'Error desconocido');
    return res.status(500).json({ error: 'Error interno al iniciar sesión' });
  }
}
