// Business rules. Pure functions so they can be unit-tested without HTTP or a database.

export const SLOTS = ['08:00', '09:00', '10:00', '11:00', '13:00', '14:00', '15:00', '16:00'];
export const BAYS = 2;                 // active bookings allowed per date + slot
export const MIN_LEAD_DAYS = 1;        // earliest booking is tomorrow
export const MAX_LEAD_DAYS = 60;
export const CLOSED_WEEKDAYS = [0];    // Sunday (0 = Sunday in getUTCDay)

export const STATUSES = ['pending', 'confirmed', 'in_progress', 'awaiting_parts', 'completed', 'cancelled'];
export const ACTIVE_STATUSES = STATUSES.filter((s) => s !== 'cancelled');

const TRANSITIONS = {
  pending: ['confirmed', 'cancelled'],
  confirmed: ['in_progress', 'cancelled'],
  in_progress: ['awaiting_parts', 'completed'],
  awaiting_parts: ['in_progress'],
  completed: [],
  cancelled: [],
};

export const CUSTOMER_CANCELLABLE = ['pending', 'confirmed'];

export function allowedNextStatuses(current, role) {
  const next = TRANSITIONS[current] ?? [];
  if (role === 'admin') return next;
  return CUSTOMER_CANCELLABLE.includes(current) ? ['cancelled'] : [];
}

export function canTransition(from, to, role) {
  return allowedNextStatuses(from, role).includes(to);
}

// The shop's time zone. Dates and slots are always shop-local. Defaults to the server's zone.
export const SHOP_TZ = process.env.SHOP_TZ || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

// The calendar date "today" in the shop's time zone, as YYYY-MM-DD.
// D1 fix: this used to be now.toISOString().slice(0, 10), which is the UTC date and is wrong
// for several hours every night in any zone that is not UTC.
export function shopToday(now = new Date(), tz = SHOP_TZ) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(now);
  const get = (type) => parts.find((p) => p.type === type).value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}

export function addDays(isoDate, days) {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function isClosedDay(isoDate) {
  return CLOSED_WEEKDAYS.includes(new Date(`${isoDate}T00:00:00Z`).getUTCDay());
}

// Returns null when the date is bookable, otherwise a message for the user.
export function checkBookingDate(isoDate, now = new Date(), tz = SHOP_TZ) {
  const today = shopToday(now, tz);
  const earliest = addDays(today, MIN_LEAD_DAYS);
  const latest = addDays(today, MAX_LEAD_DAYS);
  if (isoDate < earliest) return `Bookings open from ${earliest} (tomorrow).`;
  if (isoDate > latest) return `Bookings can be made up to ${MAX_LEAD_DAYS} days ahead (${latest}).`;
  if (isClosedDay(isoDate)) return 'The workshop is closed on Sundays.';
  return null;
}

export function remainingCapacity(activeCount) {
  return Math.max(0, BAYS - activeCount);
}
