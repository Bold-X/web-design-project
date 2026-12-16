// Explicit application state. Views never mutate state directly: they call setState (or an action
// that calls it), the store notifies subscribers, and main.js asks the current view to re-render.
//
//   event  ->  action  ->  setState(patch)  ->  derived data (selectors)  ->  view.update(state)

const listeners = new Set();

const initial = {
  user: null,               // { id, name, email, role } | null
  authChecked: false,
  route: { name: 'catalog', params: {}, query: new URLSearchParams() },

  catalog: { status: 'idle', items: [], categories: [], q: '', category: '', sort: 'name', error: null },
  bays: { status: 'idle', date: null, slots: [], reason: null },

  garage: { status: 'idle', items: [], tab: 'upcoming', error: null },
  board: { status: 'idle', items: [], filter: '', q: '', error: null },
  detail: { status: 'idle', booking: null, error: null },
  menuAdmin: { status: 'idle', items: [], error: null },
};

let state = { ...initial };

export const getState = () => state;

export function setState(patch) {
  const next = { ...state };
  for (const [key, value] of Object.entries(patch)) {
    next[key] = value && typeof value === 'object' && !Array.isArray(value) && !(value instanceof URLSearchParams)
      && state[key] && typeof state[key] === 'object' && !Array.isArray(state[key])
      ? { ...state[key], ...value }
      : value;
  }
  const prev = state;
  state = next;
  for (const fn of listeners) fn(state, prev);
}

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

// ---- Selectors (derived data) ----

export function groupByCategory(services, order = []) {
  const groups = new Map(order.map((k) => [k, []]));
  for (const s of services) {
    if (!groups.has(s.category)) groups.set(s.category, []);
    groups.get(s.category).push(s);
  }
  return [...groups.entries()].filter(([, items]) => items.length);
}

const TERMINAL = ['completed', 'cancelled'];

export function splitGarage(bookings) {
  const upcoming = bookings.filter((b) => !TERMINAL.includes(b.status));
  const past = bookings.filter((b) => TERMINAL.includes(b.status)).reverse();
  return { upcoming, past };
}

export function countByStatus(bookings) {
  const counts = { pending: 0, confirmed: 0, in_progress: 0, awaiting_parts: 0, completed: 0, cancelled: 0 };
  for (const b of bookings) counts[b.status] += 1;
  return counts;
}
