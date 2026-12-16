// Workshop board (admin). Server-side search by ref / plate / customer; status counters and the
// status filter are derived on the client from the loaded list.
import { api } from '../api.js';
import { getState, setState, countByStatus } from '../store.js';
import { h, replace, icon, photo, debounce } from '../dom.js';
import { formatDate, statusBadge, plateBadge, jobTitle, STATUS_LABELS } from '../format.js';

let seq = 0;
async function load() {
  const { q } = getState().board;
  const mine = ++seq;
  setState({ board: { status: 'loading', error: null } });
  try {
    const { bookings } = await api.bookings({ q });
    if (mine === seq) setState({ board: { status: 'ready', items: bookings } });
  } catch (err) {
    if (mine === seq) setState({ board: { status: 'error', error: err.message } });
  }
}

export default {
  title: 'Workshop board',
  mount(root) {
    setState({ board: { filter: '', q: '' } });
    const search = h('input', { class: 'input', type: 'search', id: 'board-q', placeholder: 'CC-1004, plate or customer', autocomplete: 'off' });
    search.addEventListener('input', debounce(() => { setState({ board: { q: search.value.trim() } }); load(); }, 250));
    this.counters = h('div', { class: 'counters', role: 'group', 'aria-label': 'Filter by status' });
    this.table = h('div', {});
    this.meta = h('p', { class: 'result-meta', 'aria-live': 'polite' });
    replace(root,
      h('section', { class: 'banner banner--split', 'aria-labelledby': 'board-h' },
        photo('/img/hero.webp', { cls: 'banner__img', width: 1600, height: 840, eager: true }),
        h('div', { class: 'banner__content' },
          h('div', { class: 'stack', style: 'gap:var(--s3)' }, h('p', { class: 'overline' }, 'Staff'), h('h1', { id: 'board-h' }, 'Workshop board')),
          h('div', { class: 'field', style: 'min-width:min(320px,100%)' }, h('label', { for: 'board-q' }, 'Find a job'), h('div', { class: 'search' }, icon('search'), search)))),
      this.counters, this.meta, this.table);
    load();
    return this;
  },
  update(state, prev) {
    const b = state.board;
    if (prev && prev.board === b) return;
    const counts = countByStatus(b.items);
    replace(this.counters, Object.entries(counts).map(([status, n]) => {
      const btn = h('button', { class: 'counter', type: 'button', 'aria-pressed': String(b.filter === status) },
        h('span', { class: 'counter__n' }, n), h('span', { class: 'counter__label' }, STATUS_LABELS[status]));
      btn.addEventListener('click', () => setState({ board: { filter: b.filter === status ? '' : status } }));
      return btn;
    }));

    if (b.status === 'error') return replace(this.table, h('p', { class: 'notice notice--error', role: 'alert' }, b.error));
    if (b.status === 'loading' && !b.items.length) return replace(this.table, h('div', { class: 'skeleton', style: 'height:240px' }));

    const rows = b.filter ? b.items.filter((x) => x.status === b.filter) : b.items;
    replace(this.meta,
      h('span', {}, `${rows.length} job${rows.length === 1 ? '' : 's'}${b.filter ? ` · ${STATUS_LABELS[b.filter]}` : ''}${b.q ? ` · “${b.q}”` : ''}`),
      b.filter ? h('button', { class: 'btn btn--ghost btn--sm', type: 'button', onclick: () => setState({ board: { filter: '' } }) }, 'Clear filter') : null);
    if (!rows.length) return replace(this.table, h('div', { class: 'empty' }, h('h3', {}, 'No jobs match'), h('p', { class: 'muted' }, 'Try another search or clear the status filter.')));

    replace(this.table, h('div', { class: 'table-wrap' }, h('table', { class: 'table' },
      h('caption', { class: 'visually-hidden' }, 'Bookings, ordered by drop-off time'),
      h('thead', {}, h('tr', {}, ['Ref', 'Drop-off', 'Customer', 'Car', 'Job', 'Status', ''].map((t) => h('th', { scope: 'col' }, t || h('span', { class: 'visually-hidden' }, 'Actions'))))),
      h('tbody', {}, rows.map((x) => h('tr', {},
        h('td', { 'data-label': 'Ref' }, h('a', { class: 'mono', href: `#/booking/${x.ref}` }, x.ref)),
        h('td', { 'data-label': 'Drop-off', class: 'mono' }, `${formatDate(x.appointment_date)} ${x.slot}`),
        h('td', { 'data-label': 'Customer' }, x.customer?.name ?? ''),
        h('td', { 'data-label': 'Car' }, h('span', {}, plateBadge(x.vehicle.plate), h('span', { class: 'cell-sub' }, `${x.vehicle.make} ${x.vehicle.model}`))),
        h('td', { 'data-label': 'Job' }, jobTitle(x)),
        h('td', { 'data-label': 'Status' }, statusBadge(x.status)),
        h('td', { class: 'actions-cell' }, h('div', { class: 'actions' }, h('a', { class: 'btn btn--ghost btn--sm', href: `#/booking/${x.ref}`, 'aria-label': `Open ${x.ref}` }, 'Open')))))))));
  },
};
