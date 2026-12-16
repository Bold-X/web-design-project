// J1 — Browse the service menu: server-side search + sort, client-derived category filter and counts,
// a service detail dialog, and a live bay-availability board for the next working day.
import { api } from '../api.js';
import { getState, setState, groupByCategory } from '../store.js';
import { h, replace, icon, debounce, toast } from '../dom.js';
import { formatMoney, formatDuration, formatDate, CATEGORY_LABELS } from '../format.js';

let requestSeq = 0;

async function loadServices() {
  const { q, sort } = getState().catalog;
  const seq = ++requestSeq;
  setState({ catalog: { status: 'loading', error: null } });
  try {
    const data = await api.services({ q, sort });
    if (seq !== requestSeq) return; // a newer search already started; drop this stale answer
    setState({ catalog: { status: 'ready', items: data.services, categories: data.categories } });
  } catch (err) {
    if (seq === requestSeq) setState({ catalog: { status: 'error', error: err.message } });
  }
}

async function loadBays() {
  setState({ bays: { status: 'loading' } });
  try {
    let date = new Date();
    for (let i = 0; i < 4; i++) {
      date = new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1);
      const iso = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
      const data = await api.availability(iso);
      if (data.bookable) {
        setState({ bays: { status: 'ready', date: iso, slots: data.slots, bays: data.bays } });
        return;
      }
    }
    setState({ bays: { status: 'ready', date: null, slots: [] } });
  } catch {
    setState({ bays: { status: 'error' } });
  }
}

function syncUrl({ q, category, sort }) {
  const p = new URLSearchParams();
  if (q) p.set('q', q);
  if (category) p.set('category', category);
  if (sort && sort !== 'name') p.set('sort', sort);
  const s = p.toString();
  history.replaceState(null, '', `#/${s ? `?${s}` : ''}`);
}

async function openServiceDialog(id) {
  let service;
  try {
    ({ service } = await api.service(id));
  } catch (err) {
    toast(err.message, 'error');
    return;
  }
  const dlg = h('dialog', { 'aria-labelledby': 'svc-title' },
    h('div', { class: 'dialog__head' },
      h('div', { class: 'stack', style: 'gap:6px' },
        h('p', { class: 'overline' }, CATEGORY_LABELS[service.category]),
        h('h2', { id: 'svc-title' }, service.name)),
      h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Close', onclick: () => dlg.close() }, icon('close'))),
    h('div', { class: 'dialog__body' },
      h('dl', { class: 'spec' },
        h('div', {}, h('dt', {}, 'Price'), h('dd', {}, formatMoney(service.price))),
        h('div', {}, h('dt', {}, 'Time in bay'), h('dd', {}, formatDuration(service.duration_min))),
        h('div', {}, h('dt', {}, 'Ref'), h('dd', {}, `SVC-${String(service.id).padStart(3, '0')}`))),
      h('p', {}, service.description),
      h('p', { class: 'hint' }, 'Price includes labour and the parts listed. Anything extra is quoted and approved by you before work starts.')),
    h('div', { class: 'dialog__foot' },
      h('button', { class: 'btn btn--ghost', type: 'button', onclick: () => dlg.close() }, 'Close'),
      h('a', { class: 'btn btn--signal', href: `#/book?service=${service.id}`, onclick: () => dlg.close() }, 'Book this service')));
  dlg.addEventListener('close', () => dlg.remove());
  document.body.append(dlg);
  dlg.showModal();
}

function menuItem(s) {
  return h('li', { class: 'menu__item' },
    h('div', { class: 'menu__body' },
      h('div', { class: 'menu__line' },
        h('button', { class: 'menu__name', type: 'button', onclick: () => openServiceDialog(s.id), 'aria-haspopup': 'dialog' }, s.name),
        h('span', { class: 'menu__leader', 'aria-hidden': 'true' }),
        h('span', { class: 'menu__price' }, formatMoney(s.price))),
      h('p', { class: 'menu__desc' }, s.description),
      h('p', { class: 'menu__meta' }, icon('clock'), formatDuration(s.duration_min))),
    h('div', { class: 'menu__aside' },
      h('a', { class: 'btn btn--ghost btn--sm', href: `#/book?service=${s.id}`, 'aria-label': `Book ${s.name}` }, 'Book')));
}

function bayBoard(bays) {
  if (bays.status === 'loading' || bays.status === 'idle') {
    return h('div', { class: 'bay-board' }, Array.from({ length: 8 }, () => h('div', { class: 'skeleton', style: 'height:18px' })));
  }
  if (bays.status === 'error') return h('p', { class: 'muted' }, 'Availability is unavailable right now.');
  if (!bays.date) return h('p', { class: 'muted' }, 'No open days found in the next few days.');
  return h('div', {},
    h('div', { class: 'bay-board', role: 'list' },
      bays.slots.map(({ slot, remaining }) => h('div', { class: 'bay-row', role: 'listitem', 'aria-label': `${slot}: ${remaining} of ${bays.bays} bays free` },
        h('span', {}, slot),
        h('span', { class: 'bay-cells', 'aria-hidden': 'true' },
          Array.from({ length: bays.bays }, (_, i) => h('span', { class: `bay-cell${i < bays.bays - remaining ? '' : ' bay-cell--free'}` }))),
        h('span', { class: 'bay-row__label' }, remaining ? `${remaining} free` : 'Full')))),
    h('div', { class: 'bay-legend', 'aria-hidden': 'true' }, h('span', {}, h('i', { class: 'taken' }), 'Booked'), h('span', {}, h('i', { class: 'free' }), 'Free')),
    h('a', { class: 'btn btn--signal', href: '#/book', style: 'width:100%;margin-top:var(--s5)' }, 'Book a slot'));
}

export default {
  title: 'Service menu',
  mount(root, state) {
    const q0 = state.route.query;
    setState({ catalog: { q: q0.get('q') || '', category: q0.get('category') || '', sort: q0.get('sort') || 'name' } });

    const search = h('input', { class: 'input', type: 'search', id: 'svc-search', name: 'q', autocomplete: 'off', placeholder: 'e.g. brake, oil, battery', value: getState().catalog.q });
    const onSearch = debounce(() => { setState({ catalog: { q: search.value.trim() } }); loadServices(); }, 250);
    search.addEventListener('input', onSearch);

    const sort = h('select', { class: 'select', id: 'svc-sort', name: 'sort' },
      [['name', 'Name A–Z'], ['price_asc', 'Price: low to high'], ['price_desc', 'Price: high to low'], ['duration', 'Quickest first']]
        .map(([v, l]) => h('option', { value: v, selected: v === getState().catalog.sort }, l)));
    sort.addEventListener('change', () => { setState({ catalog: { sort: sort.value } }); loadServices(); });

    this.chips = h('div', { class: 'chips', role: 'group', 'aria-label': 'Filter by category' });
    this.meta = h('div', { class: 'result-meta', 'aria-live': 'polite' });
    this.results = h('div', {});
    this.bays = h('div', { class: 'panel__body' });

    replace(root,
      h('div', { class: 'page-head' },
        h('p', { class: 'overline' }, 'Price list · labour included'),
        h('h1', {}, 'Service menu'),
        h('p', { class: 'lede' }, 'Fixed prices for the jobs we do every day. Pick one and choose a free bay, or describe a fault and we will diagnose it.')),
      h('div', { class: 'split' },
        h('section', { 'aria-labelledby': 'menu-h' },
          h('h2', { id: 'menu-h', class: 'visually-hidden' }, 'Services'),
          h('div', { class: 'toolbar' },
            h('div', { class: 'field' }, h('label', { for: 'svc-search' }, 'Search services'), h('div', { class: 'search' }, icon('search'), search)),
            h('div', { class: 'field' }, h('label', { for: 'svc-sort' }, 'Sort by'), sort)),
          this.chips, this.meta, this.results),
        h('aside', { class: 'sticky stack', 'aria-labelledby': 'bays-h' },
          h('div', { class: 'panel' },
            h('div', { class: 'panel__head' }, h('h2', { id: 'bays-h', style: 'font-size:1.1rem' }, 'Bay board'), h('span', { class: 'mono muted', 'data-bay-date': '' })),
            this.bays),
          h('div', { class: 'notice' }, 'Something wrong but not sure what? Book a ', h('a', { href: '#/book?kind=repair' }, 'repair request'), ' and tell us the symptoms.'))));

    loadServices();
    loadBays();
    return this;
  },

  update(state, prev) {
    const c = state.catalog;
    if (!prev || prev.catalog !== c) {
      syncUrl(c);
      const all = c.items;
      const visible = c.category ? all.filter((s) => s.category === c.category) : all;
      const counts = Object.fromEntries((c.categories || []).map((k) => [k, all.filter((s) => s.category === k).length]));

      const chip = (value, label, n) => h('button', {
        class: 'chip', type: 'button', 'aria-pressed': String(c.category === value),
        onclick: () => setState({ catalog: { category: value } }),
      }, label, h('span', { class: 'chip__n' }, n));
      replace(this.chips, chip('', 'All', all.length), (c.categories || []).filter((k) => counts[k] > 0 || c.category === k).map((k) => chip(k, CATEGORY_LABELS[k], counts[k])));

      if (c.status === 'loading' && !all.length) {
        replace(this.meta, 'Loading…');
        replace(this.results, Array.from({ length: 4 }, () => h('div', { class: 'skeleton', style: 'height:84px;margin-bottom:12px' })));
      } else if (c.status === 'error') {
        replace(this.meta);
        replace(this.results, h('div', { class: 'notice notice--error', role: 'alert' }, c.error, ' ', h('button', { class: 'btn btn--sm btn--ghost', type: 'button', onclick: loadServices }, 'Try again')));
      } else if (!visible.length) {
        replace(this.meta, '0 services');
        replace(this.results, h('div', { class: 'empty' },
          h('h3', {}, c.q ? `Nothing matches “${c.q}”` : 'No services in this category'),
          h('p', { class: 'muted' }, 'Try a different word, or send a repair request and describe the problem.'),
          h('a', { class: 'btn btn--ghost', href: '#/book?kind=repair' }, 'Describe a problem')));
      } else {
        replace(this.meta, h('span', {}, `${visible.length} service${visible.length === 1 ? '' : 's'}${c.q ? ` for “${c.q}”` : ''}`), c.status === 'loading' ? h('span', {}, 'Updating…') : null);
        const groups = c.sort === 'name' ? groupByCategory(visible, c.categories) : [[null, visible]];
        replace(this.results, groups.map(([cat, items]) => h('section', { class: 'menu-group', 'aria-label': cat ? CATEGORY_LABELS[cat] : 'Results' },
          cat ? h('h3', { class: 'menu-group__title' }, CATEGORY_LABELS[cat]) : null,
          h('ul', { class: 'menu' }, items.map(menuItem)))));
      }
    }
    if (!prev || prev.bays !== state.bays) {
      replace(this.bays, bayBoard(state.bays));
      const label = document.querySelector('[data-bay-date]');
      if (label) label.textContent = state.bays.date ? formatDate(state.bays.date) : '';
    }
  },
};
