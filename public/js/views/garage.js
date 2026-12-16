// Customer's own bookings, split into upcoming and past (derived from status), each with a progress rail.
import { api } from '../api.js';
import { setState, splitGarage } from '../store.js';
import { h, replace, photo } from '../dom.js';
import { formatDate, statusBadge, plateBadge, progressRail, jobTitle } from '../format.js';

async function load() {
  setState({ garage: { status: 'loading', error: null } });
  try {
    const { bookings } = await api.bookings();
    setState({ garage: { status: 'ready', items: bookings } });
  } catch (err) {
    setState({ garage: { status: 'error', error: err.message } });
  }
}

export function jobCard(b, { showCustomer = false } = {}) {
  return h('li', { class: 'job', style: `--st-c: var(--st-${b.status})` },
    h('div', { class: 'stack', style: 'gap:6px' },
      h('a', { class: 'job__ref', href: `#/booking/${b.ref}` }, b.ref),
      h('span', { class: 'job__when' }, `${formatDate(b.appointment_date)} · ${b.slot}`)),
    h('div', { class: 'job__main' },
      h('div', { class: 'job__title' }, h('span', {}, jobTitle(b)), plateBadge(b.vehicle.plate), showCustomer && b.customer ? h('span', { class: 'muted' }, b.customer.name) : null),
      progressRail(b.status)),
    h('div', { class: 'row' }, statusBadge(b.status), h('a', { class: 'btn btn--ghost btn--sm', href: `#/booking/${b.ref}`, 'aria-label': `Open ${b.ref}` }, 'Open')));
}

export default {
  title: 'My garage',
  mount(root) {
    this.tabs = h('div', { class: 'tabs', role: 'tablist', 'aria-label': 'Bookings' });
    this.list = h('div', { role: 'tabpanel', id: 'garage-panel', tabindex: '0' });
    replace(root,
      h('section', { class: 'banner banner--split', 'aria-labelledby': 'garage-h' },
        photo('/img/workshop.webp', { cls: 'banner__img', width: 1400, height: 900, eager: true }),
        h('div', { class: 'banner__content' },
          h('div', { class: 'stack', style: 'gap:var(--s3)' }, h('p', { class: 'overline' }, 'Your jobs'), h('h1', { id: 'garage-h' }, 'My garage'),
            h('p', { class: 'lede' }, 'Every booking and repair request, with its live status.')),
          h('a', { class: 'btn btn--signal', href: '#/book' }, 'New booking'))),
      this.tabs, this.list);
    load();
    return this;
  },
  update(state, prev) {
    const g = state.garage;
    if (prev && prev.garage === g) return;
    const { upcoming, past } = splitGarage(g.items);
    const tab = (id, label, n) => {
      const btn = h('button', { class: 'tab', role: 'tab', type: 'button', id: `tab-${id}`, 'aria-selected': String(g.tab === id), 'aria-controls': 'garage-panel', tabindex: g.tab === id ? '0' : '-1' },
        label, h('span', { class: 'tab__n' }, n));
      btn.addEventListener('click', () => setState({ garage: { tab: id } }));
      btn.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
          setState({ garage: { tab: g.tab === 'upcoming' ? 'past' : 'upcoming' } });
          document.querySelector('.tab[aria-selected="true"]')?.focus();
        }
      });
      return btn;
    };
    replace(this.tabs, tab('upcoming', 'Upcoming & active', upcoming.length), tab('past', 'History', past.length));
    this.list.setAttribute('aria-labelledby', `tab-${g.tab}`);

    if (g.status === 'loading' && !g.items.length) return replace(this.list, h('div', { class: 'skeleton', style: 'height:110px' }));
    if (g.status === 'error') return replace(this.list, h('p', { class: 'notice notice--error', role: 'alert' }, g.error));
    const items = g.tab === 'upcoming' ? upcoming : past;
    if (!items.length) {
      return replace(this.list, h('div', { class: 'empty' },
        h('h3', {}, g.tab === 'upcoming' ? 'No jobs on the board' : 'No finished jobs yet'),
        h('p', { class: 'muted' }, g.tab === 'upcoming' ? 'Book a service or tell us what is wrong with the car.' : 'Completed and cancelled jobs show up here.'),
        g.tab === 'upcoming' ? h('a', { class: 'btn', href: '#/book' }, 'Book now') : null));
    }
    replace(this.list, h('ul', { class: 'jobs' }, items.map((b) => jobCard(b))));
  },
};
