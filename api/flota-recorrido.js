import { verifyRequestAuth, verifyMonitoreoAccess, applyApiCors } from './_session.js';
import { getRecorridoFromNswox } from './_nswox.js';

function getTodayRdDate() {
  const now = new Date();
  const rd = new Date(now.getTime() - 4 * 60 * 60 * 1000);
  return rd.toISOString().slice(0, 10);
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

  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Método no permitido' });
  }

  const auth = await verifyRequestAuth(req);
  if (!auth.authenticated) {
    return res.status(401).json({
      error: 'No autorizado. Debes iniciar sesión para consultar el recorrido GPS.',
    });
  }

  if (!verifyMonitoreoAccess(req, auth.user?.uid)) {
    return res.status(403).json({
      error: 'Acceso bloqueado. Ingresa la clave de administrador en la sección de Monitoreo.',
    });
  }

  const query = req.query || {};
  const deviceId = String(query.device_id || '').trim();
  const dateStr = String(query.date || getTodayRdDate()).trim();

  if (!deviceId) {
    return res.status(400).json({ error: 'Debes indicar el parámetro device_id.' });
  }

  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    return res.status(400).json({ error: 'El parámetro date debe tener formato YYYY-MM-DD.' });
  }

  try {
    const data = await getRecorridoFromNswox(deviceId, dateStr);
    return res.status(200).json(data);
  } catch (err) {
    if (err?.code === 'NSWOX_CONFIG_MISSING') {
      return res.status(502).json({
        error: 'El servicio GPS no está configurado en el servidor (faltan variables de entorno NSWOX).',
      });
    }

    console.error('[api/flota-recorrido] Error consultando historial NSWOX:', err?.message || err);
    return res.status(502).json({
      error: 'No se pudo obtener el recorrido GPS de esta unidad en este momento.',
    });
  }
}
