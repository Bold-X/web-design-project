// Cross-cutting security controls: response headers, CSRF guard, login throttling.
import { HttpError } from './http.js';

export const SECURITY_HEADERS = {
  'Content-Security-Policy': [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com",
    "img-src 'self' data:",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; '),
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'same-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Cross-Origin-Opener-Policy': 'same-origin',
};

export function applySecurityHeaders(res) {
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) res.setHeader(k, v);
}

const UNSAFE = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

// CSRF defence in depth on top of SameSite=Strict cookies:
// 1. state-changing requests must carry the custom X-CarCare header (a cross-site <form> cannot add it
//    and cross-origin fetch with it triggers a CORS preflight that we never approve);
// 2. if the browser sends an Origin header, it must match our own host.
export function csrfGuard(req) {
  if (!UNSAFE.has(req.method)) return;
  if (req.headers['x-carcare'] !== '1') throw new HttpError(403, 'Missing request verification header.');
  const origin = req.headers.origin;
  if (origin) {
    let host;
    try { host = new URL(origin).host; } catch { host = null; }
    if (host !== req.headers.host) throw new HttpError(403, 'Cross-site request blocked.');
  }
}

// Fixed-window limiter for failed logins, keyed by client IP + email.
export function createLoginLimiter({ max = 5, windowMs = 15 * 60 * 1000 } = {}) {
  const hits = new Map();
  const key = (ip, email) => `${ip}|${email}`;
  return {
    check(ip, email) {
      const entry = hits.get(key(ip, email));
      if (entry && entry.until > Date.now() && entry.count >= max) {
        const retry = Math.ceil((entry.until - Date.now()) / 1000);
        throw new HttpError(429, `Too many failed sign-in attempts. Try again in ${Math.ceil(retry / 60)} minutes.`);
      }
    },
    fail(ip, email) {
      const k = key(ip, email);
      const entry = hits.get(k);
      if (!entry || entry.until <= Date.now()) hits.set(k, { count: 1, until: Date.now() + windowMs });
      else entry.count += 1;
    },
    reset(ip, email) { hits.delete(key(ip, email)); },
  };
}
