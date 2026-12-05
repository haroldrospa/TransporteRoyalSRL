import type { Plugin, ViteDevServer } from 'vite';
import type http from 'http';
import path from 'path';
import { pathToFileURL } from 'url';

interface VercelLikeRes extends http.ServerResponse {
  status: (code: number) => VercelLikeRes;
  json: (data: unknown) => VercelLikeRes;
  send: (body: unknown) => VercelLikeRes;
}

interface VercelLikeReq extends http.IncomingMessage {
  body?: unknown;
  query?: Record<string, string>;
}

const SERVER_ENV_KEYS = [
  'NSWOX_URL',
  'NSWOX_EMAIL',
  'NSWOX_PASS',
  'SESSION_SECRET',
  'MONITOREO_ADMIN_PIN',
  'GEMINI_API_KEY',
  'GEMINI_MODEL',
  'VITE_SUPABASE_URL',
  'VITE_SUPABASE_ANON_KEY',
  'VITE_SUPABASE_PUBLISHABLE_KEY',
  'SUPABASE_ANON_KEY',
];

function hydrateServerEnv(env: Record<string, string>) {
  for (const key of SERVER_ENV_KEYS) {
    if (!process.env[key] && env[key]) {
      process.env[key] = env[key];
    }
  }
}

function readRawBody(req: http.IncomingMessage, maxBytes = 1_000_000): Promise<string> {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (chunk) => {
      data += chunk;
      if (data.length > maxBytes) {
        reject(new Error('Body too large'));
      }
    });
    req.on('end', () => resolve(data));
    req.on('error', reject);
  });
}

function enhanceResponse(res: http.ServerResponse): VercelLikeRes {
  const vRes = res as VercelLikeRes;
  vRes.status = (code: number) => {
    res.statusCode = code;
    return vRes;
  };
  vRes.json = (data: unknown) => {
    if (!res.headersSent) {
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
    }
    res.end(JSON.stringify(data));
    return vRes;
  };
  vRes.send = (body: unknown) => {
    if (typeof body === 'object' && body !== null && !Buffer.isBuffer(body)) {
      return vRes.json(body);
    }
    res.end(body as string | Buffer);
    return vRes;
  };
  return vRes;
}

export function flotaApiPlugin(env: Record<string, string> = {}): Plugin {
  hydrateServerEnv(env);

  let flotaHandlerPromise: Promise<{ default: (req: VercelLikeReq, res: VercelLikeRes) => Promise<void> }> | null = null;
  let flotaRecorridoHandlerPromise: Promise<{ default: (req: VercelLikeReq, res: VercelLikeRes) => Promise<void> }> | null = null;
  let sessionHandlerPromise: Promise<{ default: (req: VercelLikeReq, res: VercelLikeRes) => Promise<void> }> | null = null;
  let unlockHandlerPromise: Promise<{ default: (req: VercelLikeReq, res: VercelLikeRes) => Promise<void> }> | null = null;
  let extractConduceHandlerPromise: Promise<{ default: (req: VercelLikeReq, res: VercelLikeRes) => Promise<void> }> | null = null;

  const getFlotaHandler = () => {
    if (!flotaHandlerPromise) {
      const target = pathToFileURL(path.resolve(process.cwd(), 'api/flota.js')).href;
      flotaHandlerPromise = import(/* @vite-ignore */ target);
    }
    return flotaHandlerPromise;
  };

  const getFlotaRecorridoHandler = () => {
    if (!flotaRecorridoHandlerPromise) {
      const target = pathToFileURL(path.resolve(process.cwd(), 'api/flota-recorrido.js')).href;
      flotaRecorridoHandlerPromise = import(/* @vite-ignore */ target);
    }
    return flotaRecorridoHandlerPromise;
  };

  const getSessionHandler = () => {
    if (!sessionHandlerPromise) {
      const target = pathToFileURL(path.resolve(process.cwd(), 'api/auth/session.js')).href;
      sessionHandlerPromise = import(/* @vite-ignore */ target);
    }
    return sessionHandlerPromise;
  };

  const getUnlockHandler = () => {
    if (!unlockHandlerPromise) {
      const target = pathToFileURL(path.resolve(process.cwd(), 'api/monitoreo/unlock.js')).href;
      unlockHandlerPromise = import(/* @vite-ignore */ target);
    }
    return unlockHandlerPromise;
  };

  const getExtractConduceHandler = () => {
    if (!extractConduceHandlerPromise) {
      const target = pathToFileURL(path.resolve(process.cwd(), 'api/extract-conduce.js')).href;
      extractConduceHandlerPromise = import(/* @vite-ignore */ target);
    }
    return extractConduceHandlerPromise;
  };

  return {
    name: 'vite-plugin-flota-api',
    configureServer(server: ViteDevServer) {
      server.middlewares.use(async (req, res, next) => {
        const rawUrl = req.url || '';
        const [pathname, searchStr] = rawUrl.split('?');

        if (
          pathname !== '/api/flota' &&
          pathname !== '/api/flota-recorrido' &&
          pathname !== '/api/auth/session' &&
          pathname !== '/api/monitoreo/unlock' &&
          pathname !== '/api/extract-conduce'
        ) {
          return next();
        }

        try {
          const vReq = req as VercelLikeReq;
          const vRes = enhanceResponse(res);

          const queryObj: Record<string, string> = {};
          if (searchStr) {
            const params = new URLSearchParams(searchStr);
            params.forEach((value, key) => {
              queryObj[key] = value;
            });
          }
          vReq.query = queryObj;

          if (req.method === 'POST' || req.method === 'PUT' || req.method === 'PATCH') {
            const maxBodyBytes = pathname === '/api/extract-conduce' ? 10_000_000 : 1_000_000;
            const rawBody = await readRawBody(req, maxBodyBytes);
            try {
              vReq.body = rawBody ? JSON.parse(rawBody) : {};
            } catch {
              vReq.body = rawBody;
            }
          }

          if (pathname === '/api/flota') {
            const mod = await getFlotaHandler();
            await mod.default(vReq, vRes);
            return;
          }

          if (pathname === '/api/flota-recorrido') {
            const mod = await getFlotaRecorridoHandler();
            await mod.default(vReq, vRes);
            return;
          }

          if (pathname === '/api/auth/session') {
            const mod = await getSessionHandler();
            await mod.default(vReq, vRes);
            return;
          }

          if (pathname === '/api/monitoreo/unlock') {
            const mod = await getUnlockHandler();
            await mod.default(vReq, vRes);
            return;
          }

          if (pathname === '/api/extract-conduce') {
            const mod = await getExtractConduceHandler();
            await mod.default(vReq, vRes);
            return;
          }
        } catch (err: any) {
          console.error('[vite-plugin-flota] Error ejecutando endpoint local:', err?.message || err);
          if (!res.headersSent) {
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(JSON.stringify({ error: 'Error interno en el servidor local' }));
          }
        }
      });
    },
  };
}
