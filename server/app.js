// Builds the request handler: security headers -> CSRF guard -> session lookup -> route -> JSON response.
// Non-API GET requests are served from /public.
import { readFile, stat } from 'node:fs/promises';
import { join, normalize, extname, dirname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { HttpError, sendJson, sendError, decodePath } from './http.js';
import { applySecurityHeaders, csrfGuard, createLoginLimiter } from './security.js';
import { currentUser } from './auth.js';
import authRoutes from './routes/auth.js';
import serviceRoutes from './routes/services.js';
import bookingRoutes from './routes/bookings.js';

const PUBLIC_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'public');
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.md': 'text/plain; charset=utf-8',
  '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8',
};

function compile(routes) {
  return routes.map(([method, path, handler]) => {
    const keys = [];
    const pattern = new RegExp(`^${path.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; })}$`);
    return { method, pattern, keys, handler };
  });
}

// D4: addresses such as "//" make new URL() throw, so parsing must happen inside the error handling.
function parseAddress(rawUrl) {
  try {
    return new URL(rawUrl, 'http://localhost');
  } catch {
    throw new HttpError(400, 'The address is not valid.');
  }
}

export function createApp(db, { now = () => new Date(), logger = console, limiter = createLoginLimiter() } = {}) {
  const routes = compile([...authRoutes, ...serviceRoutes, ...bookingRoutes]);

  async function serveStatic(req, res, pathname) {
    // Single-page app: unknown paths fall back to index.html. Path traversal is blocked by
    // normalising and confirming the result stays inside PUBLIC_DIR.
    let rel = decodePath(pathname);
    if (rel === '/' || !extname(rel)) rel = '/index.html';
    const file = normalize(join(PUBLIC_DIR, rel));
    if (!file.startsWith(PUBLIC_DIR + sep)) throw new HttpError(404, 'Not found.');
    try {
      const info = await stat(file);
      if (!info.isFile()) throw new Error('not a file');
    } catch {
      throw new HttpError(404, 'Not found.');
    }
    const body = await readFile(file);
    res.writeHead(200, {
      'Content-Type': MIME[extname(file)] || 'application/octet-stream',
      // Code changes must show at once; photos never change, so the browser may keep them a day.
      'Cache-Control': file.startsWith(join(PUBLIC_DIR, 'img') + sep) ? 'public, max-age=86400' : 'no-cache',
    });
    res.end(req.method === 'HEAD' ? undefined : body);
  }

  return async function handle(req, res) {
    const requestId = randomUUID().slice(0, 8);
    const started = Date.now();
    applySecurityHeaders(res);
    res.setHeader('X-Request-Id', requestId);
    let url = null;
    try {
      url = parseAddress(req.url);
      if (!url.pathname.startsWith('/api/')) {
        if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'Method not allowed.');
        await serveStatic(req, res, url.pathname);
        return;
      }
      csrfGuard(req);
      const candidates = routes.filter((r) => r.pattern.test(url.pathname));
      if (candidates.length === 0) throw new HttpError(404, 'No such API endpoint.');
      const route = candidates.find((r) => r.method === req.method);
      if (!route) {
        res.setHeader('Allow', candidates.map((r) => r.method).join(', '));
        throw new HttpError(405, `Method ${req.method} is not allowed here.`);
      }
      const match = route.pattern.exec(url.pathname);
      const params = Object.fromEntries(route.keys.map((k, i) => [k, decodePath(match[i + 1])]));
      const ctx = {
        req, res, db, params, now, limiter,
        query: url.searchParams,
        user: currentUser(db, req),
        ip: req.socket.remoteAddress || 'unknown',
        log: (msg) => logger.info?.(`[${requestId}] ${msg}`),
      };
      const result = await route.handler(ctx);
      sendJson(res, result.status, result.body ?? {}, result.headers);
    } catch (err) {
      if (!(err instanceof HttpError)) logger.error?.(`[${requestId}] ${req.method} ${req.url}`, err);
      if (!res.headersSent) sendError(res, err, requestId);
    } finally {
      if (url?.pathname.startsWith('/api/')) {
        logger.info?.(`[${requestId}] ${req.method} ${url.pathname}${url.search} -> ${res.statusCode} (${Date.now() - started} ms)`);
      }
    }
  };
}
