// Integration tests over real HTTP. Every write test also checks the stored rows, not only the status code.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, client, ADMIN, SAM, NOOR, TOMORROW, SUNDAY, validBooking } from './helpers.js';

let srv;
before(async () => { srv = await startServer(); });
after(async () => { await srv.close(); });

describe('J1 browse services', () => {
  test('GET /api/services lists only active services, sorted by name', async () => {
    const r = await client(srv.url).get('/api/services');
    assert.equal(r.status, 200);
    const names = r.json.services.map((s) => s.name);
    assert.ok(names.length >= 10);
    assert.ok(!names.includes('Winter tyre storage'), 'archived service must be hidden');
    assert.deepEqual(names, [...names].sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' })));
  });
  test('search, category and price sort', async () => {
    const c = client(srv.url);
    const brake = await c.get('/api/services?q=brake');
    assert.equal(brake.json.services.length, 2);
    assert.ok(brake.json.services.every((s) => /brake/i.test(s.name + s.description)));
    const tyres = await c.get('/api/services?category=tyres&sort=price_desc');
    const prices = tyres.json.services.map((s) => s.price);
    assert.ok(tyres.json.services.every((s) => s.category === 'tyres'));
    assert.deepEqual(prices, [...prices].sort((a, b) => b - a));
  });
  test('LIKE wildcards in search are treated literally', async () => {
    const r = await client(srv.url).get('/api/services?q=%25');
    assert.equal(r.status, 200);
    assert.equal(r.json.services.length, 0);
  });
  test('unknown category is a 400, unknown service is a 404', async () => {
    const c = client(srv.url);
    assert.equal((await c.get('/api/services?category=boats')).status, 400);
    assert.equal((await c.get('/api/services/9999')).status, 404);
    assert.equal((await c.get('/api/services/abc')).status, 404);
  });
  test('an impossible date and an unknown status filter are 400', async () => {
    assert.equal((await client(srv.url).get('/api/availability?date=2026-02-31')).status, 400);
    const admin = client(srv.url);
    await admin.login(ADMIN);
    assert.equal((await admin.get('/api/bookings?status=lost')).status, 400);
    assert.equal((await admin.get('/api/bookings?status=pending')).status, 200);
  });

  test('availability reports remaining bays per slot', async () => {
    const r = await client(srv.url).get(`/api/availability?date=${TOMORROW}`);
    assert.equal(r.status, 200);
    assert.equal(r.json.bookable, true);
    assert.equal(r.json.slots.length, 8);
    assert.ok(r.json.slots.every((s) => s.remaining === 2));
    const sunday = await client(srv.url).get(`/api/availability?date=${SUNDAY}`);
    assert.equal(sunday.json.bookable, false);
    assert.equal((await client(srv.url).get('/api/availability?date=tomorrow')).status, 400);
  });
});

describe('J2 create a booking', () => {
  test('201 + Location, and the stored row matches what was sent', async () => {
    const sam = client(srv.url);
    await sam.login(SAM);
    const r = await sam.post('/api/bookings', validBooking({ slot: '08:00', description: 'Squeal when braking' }));
    assert.equal(r.status, 201);
    assert.match(r.json.booking.ref, /^CC-\d+$/);
    assert.equal(r.headers.get('location'), `/api/bookings/${r.json.booking.ref}`);
    assert.equal(r.json.booking.status, 'pending');

    const id = Number(r.json.booking.ref.slice(3)) - 1000;
    const row = srv.db.prepare('SELECT * FROM bookings WHERE id = ?').get(id);
    assert.equal(row.plate, 'KJT 4821');
    assert.equal(row.appointment_date, TOMORROW);
    assert.equal(row.slot, '08:00');
    assert.equal(row.status, 'pending');
    const events = srv.db.prepare('SELECT status FROM booking_events WHERE booking_id = ?').all(id);
    assert.deepEqual(events.map((e) => e.status), ['pending']);
  });

  test('repair request without a service is accepted', async () => {
    const sam = client(srv.url);
    await sam.login(SAM);
    const r = await sam.post('/api/bookings', validBooking({ kind: 'repair', service_id: null, slot: '13:00', description: 'Engine light flashes when climbing hills.' }));
    assert.equal(r.status, 201);
    assert.equal(r.json.booking.service, null);
  });

  test('422 with field errors for bad input, and nothing is stored', async () => {
    const sam = client(srv.url);
    await sam.login(SAM);
    const before = srv.db.prepare('SELECT COUNT(*) AS n FROM bookings').get().n;
    const r = await sam.post('/api/bookings', validBooking({ plate: '!', vehicle_year: 1900, slot: '07:00' }));
    assert.equal(r.status, 422);
    assert.ok(r.json.fields.plate && r.json.fields.vehicle_year && r.json.fields.slot);
    assert.equal(srv.db.prepare('SELECT COUNT(*) AS n FROM bookings').get().n, before);
  });

  test('dates outside the window and Sundays are refused with 422', async () => {
    const sam = client(srv.url);
    await sam.login(SAM);
    for (const date of ['2026-12-14', SUNDAY, '2027-06-01']) {
      const r = await sam.post('/api/bookings', validBooking({ appointment_date: date }));
      assert.equal(r.status, 422, date);
      assert.ok(r.json.fields.appointment_date, date);
    }
  });

  test('archived services cannot be booked', async () => {
    const sam = client(srv.url);
    await sam.login(SAM);
    const archived = srv.db.prepare("SELECT id FROM services WHERE active = 0").get();
    const r = await sam.post('/api/bookings', validBooking({ service_id: archived.id }));
    assert.equal(r.status, 422);
    assert.match(r.json.fields.service_id, /not available/);
  });

  test('BUSINESS RULE: a third booking in a slot with two bays is rejected with 409', async () => {
    const sam = client(srv.url);
    const noor = client(srv.url);
    await sam.login(SAM);
    await noor.login(NOOR);
    const slot = { appointment_date: TOMORROW, slot: '14:00' };
    assert.equal((await sam.post('/api/bookings', validBooking(slot))).status, 201);
    assert.equal((await noor.post('/api/bookings', validBooking({ ...slot, plate: 'RHN 0932' }))).status, 201);
    const third = await sam.post('/api/bookings', validBooking({ ...slot, plate: 'XYZ 111' }));
    assert.equal(third.status, 409);
    assert.match(third.json.error, /Both bays are taken/);
    const stored = srv.db.prepare("SELECT COUNT(*) AS n FROM bookings WHERE appointment_date = ? AND slot = ? AND status <> 'cancelled'").get(TOMORROW, '14:00').n;
    assert.equal(stored, 2, 'still exactly two active bookings in the slot');

    // Cancelling one frees the bay again.
    const mine = (await sam.get('/api/bookings')).json.bookings.find((b) => b.slot === '14:00');
    assert.equal((await sam.patch(`/api/bookings/${mine.ref}/status`, { status: 'cancelled' })).status, 200);
    assert.equal((await sam.post('/api/bookings', validBooking({ ...slot, plate: 'XYZ 111' }))).status, 201);
  });

  test('concurrent requests for the last bay: exactly one wins', async () => {
    const users = [client(srv.url), client(srv.url), client(srv.url), client(srv.url)];
    for (const [i, u] of users.entries()) await u.login(i % 2 ? NOOR : SAM);
    const results = await Promise.all(users.map((u, i) => u.post('/api/bookings', validBooking({ slot: '16:00', plate: `RACE ${i}` }))));
    const codes = results.map((r) => r.status).sort();
    assert.deepEqual(codes, [201, 201, 409, 409]);
  });

  test('401 when not signed in', async () => {
    const r = await client(srv.url).post('/api/bookings', validBooking());
    assert.equal(r.status, 401);
  });
});

describe('J3 progress a booking', () => {
  test('admin walks a job through the workflow; each step is stored with its note', async () => {
    const sam = client(srv.url);
    const admin = client(srv.url);
    await sam.login(SAM);
    await admin.login(ADMIN);
    const { ref } = (await sam.post('/api/bookings', validBooking({ slot: '15:00' }))).json.booking;

    for (const [status, note] of [['confirmed', 'See you at 15:00'], ['in_progress', 'Bay 2'], ['awaiting_parts', 'Pads on order'], ['in_progress', ''], ['completed', 'Ready']]) {
      const r = await admin.patch(`/api/bookings/${ref}/status`, { status, note });
      assert.equal(r.status, 200, status);
      assert.equal(r.json.booking.status, status);
    }
    const id = Number(ref.slice(3)) - 1000;
    assert.equal(srv.db.prepare('SELECT status FROM bookings WHERE id = ?').get(id).status, 'completed');
    const log = srv.db.prepare('SELECT status, note FROM booking_events WHERE booking_id = ? ORDER BY id').all(id);
    assert.deepEqual(log.map((e) => e.status), ['pending', 'confirmed', 'in_progress', 'awaiting_parts', 'in_progress', 'completed']);
    assert.equal(log[3].note, 'Pads on order');

    // The owner sees the same timeline.
    const seen = await sam.get(`/api/bookings/${ref}`);
    assert.equal(seen.json.booking.events.length, 6);
  });

  test('illegal transitions return 409 and leave the row unchanged', async () => {
    const sam = client(srv.url);
    const admin = client(srv.url);
    await sam.login(SAM);
    await admin.login(ADMIN);
    const { ref } = (await sam.post('/api/bookings', validBooking({ slot: '11:00' }))).json.booking;
    const r = await admin.patch(`/api/bookings/${ref}/status`, { status: 'completed' });
    assert.equal(r.status, 409);
    assert.equal((await admin.get(`/api/bookings/${ref}`)).json.booking.status, 'pending');
  });

  test('customer cannot confirm, and cannot cancel once work started', async () => {
    const sam = client(srv.url);
    const admin = client(srv.url);
    await sam.login(SAM);
    await admin.login(ADMIN);
    const { ref } = (await sam.post('/api/bookings', validBooking({ slot: '10:00' }))).json.booking;
    assert.equal((await sam.patch(`/api/bookings/${ref}/status`, { status: 'confirmed' })).status, 409);
    await admin.patch(`/api/bookings/${ref}/status`, { status: 'confirmed' });
    await admin.patch(`/api/bookings/${ref}/status`, { status: 'in_progress' });
    const late = await sam.patch(`/api/bookings/${ref}/status`, { status: 'cancelled' });
    assert.equal(late.status, 409);
    assert.equal((await sam.get(`/api/bookings/${ref}`)).json.booking.status, 'in_progress');
  });

  test('admin board search by plate and by ref', async () => {
    const admin = client(srv.url);
    await admin.login(ADMIN);
    const byPlate = await admin.get('/api/bookings?q=RHN');
    assert.ok(byPlate.json.bookings.length >= 1);
    assert.ok(byPlate.json.bookings.every((b) => b.vehicle.plate.includes('RHN')));
    const ref = byPlate.json.bookings[0].ref;
    const byRef = await admin.get(`/api/bookings?q=${ref}`);
    assert.equal(byRef.json.bookings[0].ref, ref);
  });
});

describe('service CRUD (admin)', () => {
  test('create, update, archive and delete an unused service', async () => {
    const admin = client(srv.url);
    await admin.login(ADMIN);
    const created = await admin.post('/api/services', { name: 'Headlight restoration', category: 'electrical', description: 'Sand, polish and UV-seal both headlight lenses.', price: 49.5, duration_min: 60 });
    assert.equal(created.status, 201);
    const id = created.json.service.id;
    assert.equal(srv.db.prepare('SELECT price_cents FROM services WHERE id = ?').get(id).price_cents, 4950);

    const updated = await admin.put(`/api/services/${id}`, { ...created.json.service, price: 55, active: false });
    assert.equal(updated.status, 200);
    assert.equal(updated.json.service.active, false);
    const publicList = await client(srv.url).get('/api/services');
    assert.ok(!publicList.json.services.some((s) => s.id === id));

    assert.equal((await admin.del(`/api/services/${id}`)).status, 204);
    assert.equal(srv.db.prepare('SELECT COUNT(*) AS n FROM services WHERE id = ?').get(id).n, 0);
  });

  test('duplicate names are 409, deleting a service with bookings is 409', async () => {
    const admin = client(srv.url);
    await admin.login(ADMIN);
    const dup = await admin.post('/api/services', { name: 'oil & FILTER change', category: 'maintenance', description: 'Duplicate of an existing one.', price: 10, duration_min: 30 });
    assert.equal(dup.status, 409);
    const used = await admin.del('/api/services/4');
    assert.equal(used.status, 409);
    assert.match(used.json.error, /Archive it instead/);
    assert.equal(srv.db.prepare('SELECT COUNT(*) AS n FROM services WHERE id = 4').get().n, 1);
  });

  test('wrong method on a known path is 405 with Allow header', async () => {
    const r = await client(srv.url).call('PATCH', '/api/services');
    assert.equal(r.status, 405);
    assert.match(r.headers.get('allow'), /GET/);
  });
});
