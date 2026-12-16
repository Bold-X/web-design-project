// Menu editor (admin): full CRUD for services. Archive = soft delete; hard delete only when unused.
import { api, ApiError } from '../api.js';
import { setState } from '../store.js';
import { h, replace, field, errorSummary, setBusy, toast, confirmDialog, icon, photo } from '../dom.js';
import { formatMoney, formatDuration, CATEGORY_LABELS } from '../format.js';

async function load() {
  setState({ menuAdmin: { status: 'loading', error: null } });
  try {
    const { services } = await api.services({ all: '1', sort: 'name' });
    setState({ menuAdmin: { status: 'ready', items: services } });
  } catch (err) {
    setState({ menuAdmin: { status: 'error', error: err.message } });
  }
}

const payload = (s, overrides = {}) => ({
  name: s.name, category: s.category, description: s.description, price: s.price, duration_min: s.duration_min, active: s.active, ...overrides,
});

function openEditor(service) {
  const editing = Boolean(service);
  const s = service || { name: '', category: 'maintenance', description: '', price: '', duration_min: 60, active: true };
  const ctl = {
    name: h('input', { class: 'input', name: 'name', value: s.name, maxlength: '80', required: true }),
    category: h('select', { class: 'select', name: 'category' }, Object.entries(CATEGORY_LABELS).map(([v, l]) => h('option', { value: v, selected: v === s.category }, l))),
    price: h('input', { class: 'input', name: 'price', type: 'number', min: '0', step: '0.01', inputmode: 'decimal', value: s.price }),
    duration_min: h('input', { class: 'input', name: 'duration_min', type: 'number', min: '15', max: '480', step: '15', value: s.duration_min }),
    description: h('textarea', { class: 'textarea', name: 'description', maxlength: '500' }),
    active: h('input', { type: 'checkbox', name: 'active', checked: s.active }),
  };
  ctl.description.value = s.description;
  const summary = h('div', {});
  const body = h('div', { class: 'dialog__body' });
  const save = h('button', { class: 'btn btn--signal', type: 'submit' }, editing ? 'Save changes' : 'Add to menu');

  const render = (errors = {}) => replace(body,
    summary,
    field({ id: 'svc-name', label: 'Name', control: ctl.name, error: errors.name }),
    h('div', { class: 'grid-2' },
      field({ id: 'svc-category', label: 'Category', control: ctl.category, error: errors.category }),
      field({ id: 'svc-duration', label: 'Time in bay (minutes)', control: ctl.duration_min, error: errors.duration_min })),
    field({ id: 'svc-price', label: 'Price', hint: 'Labour and listed parts, up to two decimals.', control: ctl.price, error: errors.price }),
    field({ id: 'svc-description', label: 'What is included', control: ctl.description, error: errors.description }),
    h('label', { class: 'row', for: 'svc-active' }, Object.assign(ctl.active, { id: 'svc-active' }), h('span', {}, 'Bookable (shown on the public menu)')));

  const form = h('form', { method: 'dialog', novalidate: true },
    h('div', { class: 'dialog__head' },
      h('h2', { id: 'svc-dlg-title' }, editing ? 'Edit service' : 'New service'),
      h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Close', onclick: () => dlg.close() }, icon('close'))),
    body,
    h('div', { class: 'dialog__foot' },
      h('button', { class: 'btn btn--ghost', type: 'button', onclick: () => dlg.close() }, 'Cancel'), save));
  const dlg = h('dialog', { 'aria-labelledby': 'svc-dlg-title' }, form);

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const data = {
      name: ctl.name.value,
      category: ctl.category.value,
      description: ctl.description.value,
      price: ctl.price.value === '' ? null : Number(ctl.price.value),
      duration_min: ctl.duration_min.value === '' ? null : Number(ctl.duration_min.value),
      active: ctl.active.checked,
    };
    setBusy(save, true, 'Saving…');
    try {
      if (editing) await api.updateService(service.id, data);
      else await api.createService(data);
      dlg.close();
      toast(editing ? 'Service updated.' : 'Service added to the menu.');
      load();
    } catch (err) {
      setBusy(save, false);
      if (err instanceof ApiError && Object.keys(err.fields).length) {
        const prefixed = Object.fromEntries(Object.entries(err.fields).map(([k, v]) => [k === 'duration_min' ? 'duration' : k, v]));
        render(err.fields);
        replace(summary, errorSummary(prefixed, 'svc-'));
        summary.querySelector('.error-summary')?.focus();
      } else {
        toast(err.message, 'error');
      }
    }
  });
  render();
  dlg.addEventListener('close', () => dlg.remove());
  document.body.append(dlg);
  dlg.showModal();
}

async function toggleActive(s) {
  try {
    await api.updateService(s.id, payload(s, { active: !s.active }));
    toast(s.active ? `${s.name} archived. It no longer appears on the menu.` : `${s.name} is bookable again.`);
    load();
  } catch (err) { toast(err.message, 'error'); }
}

async function remove(s) {
  const ok = await confirmDialog({ title: `Delete “${s.name}”?`, body: 'This removes the service permanently. Services with bookings cannot be deleted; archive them instead.', confirmLabel: 'Delete', danger: true });
  if (!ok) return;
  try {
    await api.deleteService(s.id);
    toast(`${s.name} deleted.`);
    load();
  } catch (err) { toast(err.message, 'error'); }
}

export default {
  title: 'Menu editor',
  mount(root) {
    this.table = h('div', {});
    replace(root,
      h('section', { class: 'banner banner--split', 'aria-labelledby': 'menu-admin-h' },
        photo('/img/engine.webp', { cls: 'banner__img', width: 900, height: 600, eager: true }),
        h('div', { class: 'banner__content' },
          h('div', { class: 'stack', style: 'gap:var(--s3)' }, h('p', { class: 'overline' }, 'Staff'), h('h1', { id: 'menu-admin-h' }, 'Menu editor'),
            h('p', { class: 'lede' }, 'Archived services stay on old job cards but cannot be booked.')),
          h('button', { class: 'btn btn--signal', type: 'button', onclick: () => openEditor(null) }, icon('plus'), 'New service'))),
      this.table);
    load();
    return this;
  },
  update(state, prev) {
    const m = state.menuAdmin;
    if (prev && prev.menuAdmin === m) return;
    if (m.status === 'error') return replace(this.table, h('p', { class: 'notice notice--error', role: 'alert' }, m.error));
    if (m.status === 'loading' && !m.items.length) return replace(this.table, h('div', { class: 'skeleton', style: 'height:300px' }));
    replace(this.table, h('div', { class: 'table-wrap' }, h('table', { class: 'table' },
      h('caption', { class: 'visually-hidden' }, 'All services including archived'),
      h('thead', {}, h('tr', {}, ['Service', 'Category', 'Time', 'Price', 'State', ''].map((t, i) => h('th', { scope: 'col', class: i === 3 ? 'num' : null }, t || h('span', { class: 'visually-hidden' }, 'Actions'))))),
      h('tbody', {}, m.items.map((s) => h('tr', { class: s.active ? null : 'row-archived' },
        h('td', { 'data-label': 'Service' }, h('strong', {}, s.name)),
        h('td', { 'data-label': 'Category' }, CATEGORY_LABELS[s.category]),
        h('td', { 'data-label': 'Time', class: 'mono' }, formatDuration(s.duration_min)),
        h('td', { 'data-label': 'Price', class: 'num' }, formatMoney(s.price)),
        h('td', { 'data-label': 'State' }, s.active ? h('span', { class: 'status status--completed' }, 'On menu') : h('span', { class: 'status status--cancelled' }, 'Archived')),
        h('td', { class: 'actions-cell' }, h('div', { class: 'actions' },
          h('button', { class: 'btn btn--ghost btn--sm', type: 'button', onclick: () => openEditor(s), 'aria-label': `Edit ${s.name}` }, 'Edit'),
          h('button', { class: 'btn btn--ghost btn--sm', type: 'button', onclick: () => toggleActive(s), 'aria-label': `${s.active ? 'Archive' : 'Restore'} ${s.name}` }, s.active ? 'Archive' : 'Restore'),
          h('button', { class: 'btn btn--ghost btn--sm', type: 'button', onclick: () => remove(s), 'aria-label': `Delete ${s.name}` }, 'Delete')))))))));
  },
};
