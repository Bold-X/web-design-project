// Data must survive a normal restart: write through HTTP, stop the server and close the database,
// start a new server on the same file, read the data back through HTTP.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { startServer, client, SAM, ADMIN, validBooking } from './helpers.js';

test('bookings, status changes and service edits survive a server restart', async () => {
  const first = await startServer();
  const sam = client(first.url);
  await sam.login(SAM);
  const { ref } = (await sam.post('/api/bookings', validBooking({ slot: '13:00', description: 'Persist me' }))).json.booking;
  const admin = client(first.url);
  await admin.login(ADMIN);
  await admin.patch(`/api/bookings/${ref}/status`, { status: 'confirmed', note: 'Before restart' });
  await admin.put('/api/services/1', { name: 'Oil & filter change', category: 'maintenance', description: 'Edited before restart.', price: 47, duration_min: 45 });
  await first.close({ keepFiles: true });

  const second = await startServer({ dbPath: first.path });
  try {
    const sam2 = client(second.url);
    await sam2.login(SAM); // the user table survived too
    const b = (await sam2.get(`/api/bookings/${ref}`)).json.booking;
    assert.equal(b.status, 'confirmed');
    assert.equal(b.description, 'Persist me');
    assert.equal(b.events.at(-1).note, 'Before restart');
    const svc = (await client(second.url).get('/api/services/1')).json.service;
    assert.equal(svc.price, 47);
    assert.equal(svc.description, 'Edited before restart.');
  } finally {
    await second.close();
    rmSync(first.dir, { recursive: true, force: true });
  }
});

test('the old session is still valid after restart (sessions are stored in SQLite)', async () => {
  const first = await startServer();
  const sam = client(first.url);
  await sam.login(SAM);
  const cookie = sam.cookie;
  await first.close({ keepFiles: true });
  const second = await startServer({ dbPath: first.path });
  try {
    const r = await fetch(`${second.url}/api/auth/me`, { headers: { Cookie: cookie } });
    assert.equal((await r.json()).user.email, SAM.email);
  } finally {
    await second.close();
    rmSync(first.dir, { recursive: true, force: true });
  }
});
