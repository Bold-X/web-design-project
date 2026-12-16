// Test harness: a real HTTP server on a random port with its own temporary SQLite file.
import { createServer } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb } from '../server/db.js';
import { createApp } from '../server/app.js';
import { seedIfEmpty } from '../server/seed.js';

// Monday 14 Dec 2026, 12:00 UTC: the same calendar date in every zone from UTC-11 to UTC+11.
export const FIXED_NOW = new Date('2026-12-14T12:00:00Z');
export const TOMORROW = '2026-12-15';
export const SUNDAY = '2026-12-20';

export const ADMIN = { email: 'admin@carcare.local', password: 'admin-test-pass-1' };
export const SAM = { email: 'sam@carcare.local', password: 'sam-test-pass-1' };
export const NOOR = { email: 'noor@carcare.local', password: 'noor-test-pass-1' };

const silent = { info() {}, error() {} };

export async function startServer({ dbPath } = {}) {
  const dir = dbPath ? null : mkdtempSync(join(tmpdir(), 'carcare-test-'));
  const path = dbPath || join(dir, 'test.db');
  process.env.SEED_ADMIN_PASSWORD = ADMIN.password;
  process.env.SEED_CUSTOMER_PASSWORD = SAM.password;
  process.env.SEED_OTHER_PASSWORD = NOOR.password;
  const db = openDb(path);
  seedIfEmpty(db, { quiet: true, samples: false, writeCredentials: false });
  const server = createServer(createApp(db, { now: () => FIXED_NOW, logger: silent }));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${server.address().port}`;
  return {
    url, db, path, dir,
    async close({ keepFiles = false } = {}) {
      await new Promise((r) => server.close(r));
      db.close();
      if (dir && !keepFiles) rmSync(dir, { recursive: true, force: true });
    },
  };
}

// Minimal HTTP client with a cookie jar, so each test user has its own session.
export function client(baseUrl) {
  let cookie = '';
  async function call(method, path, { body, headers = {}, raw } = {}) {
    const h = { 'X-CarCare': '1', ...headers };
    if (cookie) h.Cookie = cookie;
    let payload;
    if (raw !== undefined) payload = raw;
    else if (body !== undefined) { payload = JSON.stringify(body); h['Content-Type'] ??= 'application/json'; }
    const res = await fetch(baseUrl + path, { method, headers: h, body: payload, redirect: 'manual' });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0].endsWith('=') ? '' : set.split(';')[0];
    const text = await res.text();
    let json = null;
    try { json = text ? JSON.parse(text) : null; } catch { /* not JSON */ }
    return { status: res.status, headers: res.headers, json, text };
  }
  return {
    get: (p, o) => call('GET', p, o),
    post: (p, body, o = {}) => call('POST', p, { ...o, body }),
    put: (p, body, o = {}) => call('PUT', p, { ...o, body }),
    patch: (p, body, o = {}) => call('PATCH', p, { ...o, body }),
    del: (p, o) => call('DELETE', p, o),
    call,
    async login({ email, password }) {
      const r = await call('POST', '/api/auth/login', { body: { email, password } });
      if (r.status !== 200) throw new Error(`login failed for ${email}: ${r.status}`);
      return r;
    },
    get cookie() { return cookie; },
  };
}

export const validBooking = (overrides = {}) => ({
  kind: 'service',
  service_id: 4,
  vehicle_make: 'Toyota',
  vehicle_model: 'Corolla',
  vehicle_year: 2017,
  plate: 'kjt 4821',
  appointment_date: TOMORROW,
  slot: '09:00',
  description: '',
  ...overrides,
});
