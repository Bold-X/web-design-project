// Verifies each security control listed in the project report (section 4.2). Test names carry the control id (S1…S12).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, client, ADMIN, SAM, NOOR, validBooking } from './helpers.js';

let srv;
before(async () => { srv = await startServer(); });
after(async () => { await srv.close(); });

test('S1 passwords are stored as salted scrypt hashes, never in plain text', () => {
  const rows = srv.db.prepare('SELECT password_hash FROM users').all();
  for (const { password_hash: h } of rows) {
    assert.match(h, /^scrypt\$16384\$[A-Za-z0-9+/=]+\$[A-Za-z0-9+/=]+$/);
    assert.ok(!h.includes(SAM.password) && !h.includes(ADMIN.password));
  }
  const [a, b] = rows.map((r) => r.password_hash.split('$')[2]);
  assert.notEqual(a, b, 'each hash has its own salt');
});

test('S2 session cookie is HttpOnly + SameSite=Strict, and only a hash of the token is stored', async () => {
  const c = client(srv.url);
  const r = await c.login(SAM);
  const cookie = r.headers.get('set-cookie');
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /SameSite=Strict/);
  const token = c.cookie.split('=')[1];
  const stored = srv.db.prepare('SELECT token_hash FROM sessions').all().map((s) => s.token_hash);
  assert.ok(!stored.includes(token), 'raw token must not be in the database');
  assert.ok(stored.every((t) => /^[a-f0-9]{64}$/.test(t)));
});

test('S2 logout invalidates the session on the server', async () => {
  const c = client(srv.url);
  await c.login(SAM);
  const stolen = c.cookie;
  await c.post('/api/auth/logout');
  const replay = await fetch(`${srv.url}/api/bookings`, { headers: { Cookie: stolen } });
  assert.equal(replay.status, 401);
});

test('S3 login errors do not reveal whether an email exists', async () => {
  const c = client(srv.url);
  const unknown = await c.post('/api/auth/login', { email: 'nobody@example.com', password: 'whatever1' });
  const wrong = await c.post('/api/auth/login', { email: 'noor@carcare.local', password: 'whatever1' });
  assert.equal(unknown.status, 401);
  assert.equal(wrong.status, 401);
  assert.equal(unknown.json.error, wrong.json.error);
});

test('S4 repeated failed logins are throttled with 429', async () => {
  const c = client(srv.url);
  const email = 'victim@example.com';
  const password = 'victim-pass-1';
  assert.equal((await c.post('/api/auth/register', { name: 'Victim', email, password })).status, 201);
  for (let i = 0; i < 5; i++) assert.equal((await c.post('/api/auth/login', { email, password: `bad-guess-${i}` })).status, 401);
  const blocked = await c.post('/api/auth/login', { email, password });
  assert.equal(blocked.status, 429, 'even the right password is refused while locked');
});

test('S5 customers cannot reach admin endpoints (403) and anonymous users get 401', async () => {
  const sam = client(srv.url);
  await sam.login(SAM);
  const svc = { name: 'Free stuff', category: 'engine', description: 'Should never be created', price: 0, duration_min: 30 };
  assert.equal((await sam.post('/api/services', svc)).status, 403);
  assert.equal((await sam.del('/api/services/1')).status, 403);
  assert.equal((await client(srv.url).post('/api/services', svc)).status, 401);
  assert.equal(srv.db.prepare("SELECT COUNT(*) AS n FROM services WHERE name = 'Free stuff'").get().n, 0);
});

test('S6 a customer cannot read or change another customer\'s booking (IDOR → 404)', async () => {
  const sam = client(srv.url);
  const noor = client(srv.url);
  await sam.login(SAM);
  await noor.login(NOOR);
  const { ref } = (await sam.post('/api/bookings', validBooking({ slot: '09:00' }))).json.booking;
  assert.equal((await noor.get(`/api/bookings/${ref}`)).status, 404);
  assert.equal((await noor.patch(`/api/bookings/${ref}/status`, { status: 'cancelled' })).status, 404);
  assert.ok(!(await noor.get('/api/bookings')).json.bookings.some((b) => b.ref === ref));
  assert.equal((await sam.get(`/api/bookings/${ref}`)).json.booking.status, 'pending');
});

test('S7 state-changing requests without the CSRF header or from another origin are refused', async () => {
  const sam = client(srv.url);
  await sam.login(SAM);
  const noHeader = await fetch(`${srv.url}/api/bookings`, {
    method: 'POST', headers: { Cookie: sam.cookie, 'Content-Type': 'application/json' }, body: JSON.stringify(validBooking()),
  });
  assert.equal(noHeader.status, 403);
  const crossSite = await sam.post('/api/bookings', validBooking(), { headers: { Origin: 'https://evil.example' } });
  assert.equal(crossSite.status, 403);
  const form = await sam.call('POST', '/api/auth/logout', { raw: 'a=1', headers: { 'X-CarCare': '', 'Content-Type': 'application/x-www-form-urlencoded' } });
  assert.equal(form.status, 403);
});

test('S8 SQL injection payloads are treated as data', async () => {
  const c = client(srv.url);
  const r = await c.get(`/api/services?q=${encodeURIComponent("' OR 1=1 --")}`);
  assert.equal(r.status, 200);
  assert.equal(r.json.services.length, 0);
  const login = await c.post('/api/auth/login', { email: "admin@carcare.local' --", password: 'x' });
  assert.equal(login.status, 401);
  assert.ok(srv.db.prepare('SELECT COUNT(*) AS n FROM services').get().n > 5, 'table still intact');
});

test('S9 HTML in user input is stored verbatim and returned as JSON text (rendered with textContent)', async () => {
  const sam = client(srv.url);
  await sam.login(SAM);
  const payload = '<img src=x onerror=alert(1)> brakes squeal';
  const r = await sam.post('/api/bookings', validBooking({ slot: '11:00', description: payload }));
  assert.equal(r.status, 201);
  assert.equal(r.json.booking.description, payload);
  assert.match(r.headers.get('content-type'), /^application\/json/);
});

test('S10 security headers are present on API and static responses', async () => {
  for (const path of ['/', '/api/services']) {
    const r = await fetch(srv.url + path);
    const csp = r.headers.get('content-security-policy');
    assert.match(csp, /default-src 'self'/);
    assert.match(csp, /script-src 'self'/);
    assert.ok(!csp.includes('unsafe-inline'));
    assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(r.headers.get('x-frame-options'), 'DENY');
  }
});

test('S11 malformed, oversized and wrong-type bodies are rejected before any processing', async () => {
  const sam = client(srv.url);
  await sam.login(SAM);
  assert.equal((await sam.call('POST', '/api/bookings', { raw: '{"kind":', headers: { 'Content-Type': 'application/json' } })).status, 400);
  assert.equal((await sam.call('POST', '/api/bookings', { raw: 'kind=service', headers: { 'Content-Type': 'text/plain' } })).status, 415);
  const big = JSON.stringify(validBooking({ description: 'x'.repeat(20000) }));
  assert.equal((await sam.call('POST', '/api/bookings', { raw: big, headers: { 'Content-Type': 'application/json' } })).status, 413);
  assert.equal((await sam.post('/api/bookings', [1, 2, 3])).status, 422);
});

test('S12 static file server does not allow path traversal', async () => {
  for (const p of ['/..%2fserver%2fauth.js', '/%2e%2e/%2e%2e/package.json', '/css/..%2f..%2fdata%2fcarcare.db']) {
    const r = await fetch(srv.url + p);
    assert.equal(r.status, 404, p);
  }
});

test('S13 unexpected errors return a generic 500 without stack traces', async () => {
  const admin = client(srv.url);
  await admin.login(ADMIN);
  srv.db.exec('ALTER TABLE booking_events RENAME TO booking_events_tmp');
  try {
    const r = await admin.get('/api/bookings/CC-1001');
    assert.equal(r.status, 500);
    assert.equal(r.json.error, 'Something went wrong on our side.');
    assert.ok(r.json.requestId);
    assert.ok(!/at |sqlite|booking_events/i.test(r.text));
  } finally {
    srv.db.exec('ALTER TABLE booking_events_tmp RENAME TO booking_events');
  }
});
