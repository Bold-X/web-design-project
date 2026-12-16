// Presentation formatting. Change CURRENCY to match your locale.
import { h } from './dom.js';

export const CURRENCY = 'USD';
const money = new Intl.NumberFormat(undefined, { style: 'currency', currency: CURRENCY, maximumFractionDigits: 2, minimumFractionDigits: 0 });
export const formatMoney = (n) => money.format(n);

export function formatDuration(min) {
  if (min < 60) return `${min} min`;
  const hrs = Math.floor(min / 60);
  const rest = min % 60;
  return rest ? `${hrs} h ${rest} min` : `${hrs} h`;
}

const dateFmt = new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
export const formatDate = (iso) => dateFmt.format(new Date(`${iso}T12:00:00`));

const stampFmt = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
export const formatStamp = (iso) => stampFmt.format(new Date(iso));

export const CATEGORY_LABELS = {
  maintenance: 'Routine maintenance',
  brakes: 'Brakes',
  engine: 'Engine',
  tyres: 'Tyres & wheels',
  electrical: 'Electrical & A/C',
  diagnostics: 'Diagnostics',
};

// Photos in /img (credits: public/img/CREDITS.md).
export const CATEGORY_IMAGES = {
  maintenance: '/img/maintenance.webp',
  brakes: '/img/brakes.webp',
  engine: '/img/engine.webp',
  tyres: '/img/tyres.webp',
  electrical: '/img/electrical.webp',
  diagnostics: '/img/diagnostics.webp',
};
export const categoryImage = (cat) => CATEGORY_IMAGES[cat] || '/img/workshop.webp';

export const STATUS_LABELS = {
  pending: 'Pending',
  confirmed: 'Confirmed',
  in_progress: 'In the bay',
  awaiting_parts: 'Awaiting parts',
  completed: 'Ready / done',
  cancelled: 'Cancelled',
};

export const statusBadge = (status) => h('span', { class: `status status--${status}` }, STATUS_LABELS[status] ?? status);

export const plateBadge = (plate) => h('span', { class: 'plate', 'aria-label': `Plate ${plate}` }, plate);

export const jobTitle = (b) => (b.kind === 'repair' ? (b.service ? `Repair · ${b.service.name}` : 'Repair request') : b.service?.name ?? 'Service');

const RAIL = [
  ['pending', 'Received'],
  ['confirmed', 'Confirmed'],
  ['in_progress', 'In the bay'],
  ['completed', 'Ready'],
];

// Progress rail derived from the status. awaiting_parts sits on the "In the bay" step.
export function progressRail(status) {
  const position = { pending: 0, confirmed: 1, in_progress: 2, awaiting_parts: 2, completed: 3 }[status];
  const cancelled = status === 'cancelled';
  return h('ol', { class: `rail${cancelled ? ' rail--cancelled' : ''}`, 'aria-label': `Progress: ${STATUS_LABELS[status]}` },
    RAIL.map(([, label], i) => {
      const cls = cancelled ? '' : i < position || (i === position && status === 'completed') ? ' rail__step--done' : i === position ? ' rail__step--current' : '';
      const text = i === 2 && status === 'awaiting_parts' ? 'Awaiting parts' : label;
      return h('li', { class: `rail__step${cls}`, 'aria-current': !cancelled && i === position ? 'step' : null }, text);
    }));
}
