import { HttpError, readJson, validationError } from '../http.js';
import { validateBooking, validateStatusChange, hasErrors, isRealDate } from '../validation.js';
import { requireUser } from '../auth.js';
import { transaction, bookingRef, parseBookingRef } from '../db.js';
import {
  SLOTS, STATUSES, BAYS, checkBookingDate, remainingCapacity, allowedNextStatuses, canTransition, shopToday, addDays, MAX_LEAD_DAYS,
} from '../rules.js';

const BOOKING_SELECT = `
  SELECT b.*, s.name AS service_name, s.category AS service_category, s.price_cents, s.duration_min, u.name AS customer_name, u.email AS customer_email
  FROM bookings b
  LEFT JOIN services s ON s.id = b.service_id
  JOIN users u ON u.id = b.user_id`;

function toBooking(r, viewer) {
  const out = {
    ref: bookingRef(r.id),
    kind: r.kind,
    service: r.service_id ? { id: r.service_id, name: r.service_name, category: r.service_category, price: r.price_cents / 100, duration_min: r.duration_min } : null,
    vehicle: { make: r.vehicle_make, model: r.vehicle_model, year: r.vehicle_year, plate: r.plate },
    appointment_date: r.appointment_date,
    slot: r.slot,
    description: r.description,
    status: r.status,
    created_at: r.created_at,
    updated_at: r.updated_at,
    allowed_next: allowedNextStatuses(r.status, viewer.role),
  };
  if (viewer.role === 'admin') out.customer = { name: r.customer_name, email: r.customer_email };
  return out;
}

const activeInSlot = (db, date, slot) => db
  .prepare("SELECT COUNT(*) AS n FROM bookings WHERE appointment_date = ? AND slot = ? AND status <> 'cancelled'")
  .get(date, slot).n;

// Loads a booking the viewer may see. Other people's bookings answer 404, not 403,
// so booking references cannot be probed.
function loadVisibleBooking(ctx, ref) {
  const id = parseBookingRef(ref);
  const row = id ? ctx.db.prepare(`${BOOKING_SELECT} WHERE b.id = ?`).get(id) : null;
  if (!row || (ctx.user.role !== 'admin' && row.user_id !== ctx.user.id)) throw new HttpError(404, 'Booking not found.');
  return row;
}

export default [
  ['GET', '/api/availability', async (ctx) => {
    const date = ctx.query.get('date') || '';
    if (!isRealDate(date)) throw new HttpError(400, 'Query parameter "date" must be a real date (YYYY-MM-DD).');
    const reason = checkBookingDate(date, ctx.now());
    const rows = ctx.db.prepare(`
      SELECT slot, COUNT(*) AS n FROM bookings
      WHERE appointment_date = ? AND status <> 'cancelled' GROUP BY slot`).all(date);
    const used = Object.fromEntries(rows.map((r) => [r.slot, r.n]));
    const today = shopToday(ctx.now());
    return {
      status: 200,
      body: {
        date,
        bookable: reason === null,
        reason,
        bays: BAYS,
        window: { from: addDays(today, 1), to: addDays(today, MAX_LEAD_DAYS) },
        slots: SLOTS.map((slot) => ({ slot, remaining: reason ? 0 : remainingCapacity(used[slot] || 0) })),
      },
    };
  }],

  ['GET', '/api/bookings', async (ctx) => {
    const user = requireUser(ctx);
    const where = [];
    const params = [];
    if (user.role !== 'admin') { where.push('b.user_id = ?'); params.push(user.id); }
    const status = ctx.query.get('status');
    if (status && !STATUSES.includes(status)) throw new HttpError(400, `Status must be one of: ${STATUSES.join(', ')}.`);
    if (status) { where.push('b.status = ?'); params.push(status); }
    const q = (ctx.query.get('q') || '').trim().slice(0, 40);
    if (q) {
      const id = parseBookingRef(q);
      const like = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
      where.push("(b.id = ? OR b.plate LIKE ? ESCAPE '\\' OR u.name LIKE ? ESCAPE '\\' OR b.vehicle_make LIKE ? ESCAPE '\\')");
      params.push(id ?? -1, like, like, like);
    }
    const rows = ctx.db.prepare(`${BOOKING_SELECT} ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
      ORDER BY b.appointment_date ASC, b.slot ASC, b.id ASC`).all(...params);
    return { status: 200, body: { bookings: rows.map((r) => toBooking(r, user)) } };
  }],

  ['GET', '/api/bookings/:ref', async (ctx) => {
    requireUser(ctx);
    const row = loadVisibleBooking(ctx, ctx.params.ref);
    const events = ctx.db.prepare(`
      SELECT e.status, e.note, e.created_at, u.name AS actor_name, u.role AS actor_role
      FROM booking_events e LEFT JOIN users u ON u.id = e.actor_id
      WHERE e.booking_id = ? ORDER BY e.id ASC`).all(row.id).map((e) => ({ ...e }));
    return { status: 200, body: { booking: { ...toBooking(row, ctx.user), events } } };
  }],

  ['POST', '/api/bookings', async (ctx) => {
    const user = requireUser(ctx);
    const now = ctx.now();
    const { value, errors } = validateBooking(await readJson(ctx.req), now);
    if (errors.body) throw validationError(errors); // D2: body was not an object; no value to inspect
    if (!errors.appointment_date && value.appointment_date) {
      const reason = checkBookingDate(value.appointment_date, now);
      if (reason) errors.appointment_date = reason;
    }
    if (value.service_id && !errors.service_id) {
      const svc = ctx.db.prepare('SELECT active FROM services WHERE id = ?').get(value.service_id);
      if (!svc || svc.active !== 1) errors.service_id = 'This service is not available for booking.';
    }
    if (hasErrors(errors)) throw validationError(errors);

    const id = transaction(ctx.db, () => {
      if (activeInSlot(ctx.db, value.appointment_date, value.slot) >= BAYS) {
        throw new HttpError(409, `Both bays are taken at ${value.slot} on ${value.appointment_date}. Pick another slot.`,
          { slot: 'This slot just filled up.' });
      }
      const { lastInsertRowid } = ctx.db.prepare(`
        INSERT INTO bookings (user_id, kind, service_id, vehicle_make, vehicle_model, vehicle_year, plate,
                              appointment_date, slot, description)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
        user.id, value.kind, value.service_id, value.vehicle_make, value.vehicle_model, value.vehicle_year,
        value.plate, value.appointment_date, value.slot, value.description,
      );
      const newId = Number(lastInsertRowid);
      ctx.db.prepare('INSERT INTO booking_events (booking_id, status, note, actor_id) VALUES (?, ?, ?, ?)')
        .run(newId, 'pending', value.kind === 'repair' ? 'Repair request received.' : 'Booking received.', user.id);
      return newId;
    });

    const row = ctx.db.prepare(`${BOOKING_SELECT} WHERE b.id = ?`).get(id);
    ctx.log(`booking created ${bookingRef(id)} ${value.appointment_date} ${value.slot} by user ${user.id}`);
    return { status: 201, headers: { Location: `/api/bookings/${bookingRef(id)}` }, body: { booking: toBooking(row, user) } };
  }],

  ['PATCH', '/api/bookings/:ref/status', async (ctx) => {
    const user = requireUser(ctx);
    const { value, errors } = validateStatusChange(await readJson(ctx.req));
    if (hasErrors(errors)) throw validationError(errors);

    const row = transaction(ctx.db, () => {
      const current = loadVisibleBooking(ctx, ctx.params.ref);
      if (!canTransition(current.status, value.status, user.role)) {
        const allowed = allowedNextStatuses(current.status, user.role);
        throw new HttpError(409, allowed.length
          ? `A ${current.status.replace('_', ' ')} booking can only move to: ${allowed.join(', ')}.`
          : `This booking is ${current.status.replace('_', ' ')} and cannot be changed${user.role === 'admin' ? '' : ' by you'}.`);
      }
      ctx.db.prepare("UPDATE bookings SET status = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?")
        .run(value.status, current.id);
      ctx.db.prepare('INSERT INTO booking_events (booking_id, status, note, actor_id) VALUES (?, ?, ?, ?)')
        .run(current.id, value.status, value.note, user.id);
      return ctx.db.prepare(`${BOOKING_SELECT} WHERE b.id = ?`).get(current.id);
    });
    ctx.log(`booking ${bookingRef(row.id)} -> ${value.status} by user ${user.id}`);
    return { status: 200, body: { booking: toBooking(row, user) } };
  }],
];
