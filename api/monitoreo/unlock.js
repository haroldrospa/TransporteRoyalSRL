import {
  verifyRequestAuth,
  verifyAdminPin,
  verifyMonitoreoAccess,
  signMonitoreoToken,
  buildMonitoreoCookie,
  buildClearMonitoreoCookie,
  isSecureRequest,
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

  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }

  const secure = isSecureRequest(req);

  if (req.method === 'DELETE') {
    res.setHeader('Set-Cookie', buildClearMonitoreoCookie(secure));
    return res.status(200).json({ unlocked: false });
  }

  // Requiere sesión de usuario activa
  const auth = await verifyRequestAuth(req);
  if (!auth.authenticated) {
    return res.status(401).json({
      unlocked: false,
      error: 'No autorizado. Debes iniciar sesión primero.',
    });
  }

  if (req.method === 'GET') {
    const unlocked = verifyMonitoreoAccess(req, auth.user?.uid);
    return res.status(200).json({ unlocked });
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Método no permitido' });
  }

  const { pin } = parseBody(req);
  if (!verifyAdminPin(typeof pin === 'string' ? pin : String(pin ?? ''))) {
    return res.status(403).json({
      unlocked: false,
      error: 'Clave de administrador incorrecta.',
    });
  }

  const token = signMonitoreoToken(auth.user?.uid);
  res.setHeader('Set-Cookie', buildMonitoreoCookie(token, secure));
  return res.status(200).json({ unlocked: true, monitoreoToken: token });
}
