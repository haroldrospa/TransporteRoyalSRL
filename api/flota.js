import { verifyRequestAuth, verifyMonitoreoAccess, applyApiCors } from './_session.js';
import { getFlotaFromNswox } from './_nswox.js';

export default async function handler(req, res) {
  applyApiCors(req, res);
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');

  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }

  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Método no permitido' });
  }

  // 1. Validar sesión autenticada del usuario
  const auth = await verifyRequestAuth(req);
  if (!auth.authenticated) {
    return res.status(401).json({
      error: 'No autorizado. Debes iniciar sesión para acceder al monitoreo de flota.',
    });
  }

  // 2. Validar clave administrativa de monitoreo desbloqueada
  if (!verifyMonitoreoAccess(req, auth.user?.uid)) {
    return res.status(403).json({
      error: 'Acceso bloqueado. Ingresa la clave de administrador en la sección de Monitoreo.',
    });
  }

  // 3. Consultar NSWOX (con caché en memoria de 10s y reintento único si expira el hash)
  try {
    const data = await getFlotaFromNswox();
    return res.status(200).json(data);
  } catch (err) {
    if (err?.code === 'NSWOX_CONFIG_MISSING') {
      console.error('[api/flota] Variables de entorno NSWOX incompletas');
      return res.status(502).json({
        error: 'El servicio GPS no está configurado en el servidor (faltan variables de entorno NSWOX).',
      });
    }

    console.error('[api/flota] Error consultando NSWOX:', err?.message || 'Error desconocido');
    return res.status(502).json({
      error: 'No se pudo obtener la información GPS de la flota en este momento.',
    });
  }
}
