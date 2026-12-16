// Booking detail: job card, progress rail and timeline for everyone; status controls (J3) for staff,
// and a cancel button for the owner while the job has not started. The allowed next statuses come
// from the server (booking.allowed_next), so the UI never offers a move the rules would reject.
import { api } from '../api.js';
import { setState } from '../store.js';
import { h, replace, setBusy, toast, confirmDialog, icon, field, photo } from '../dom.js';
import { formatDate, formatStamp, formatMoney, formatDuration, statusBadge, plateBadge, progressRail, jobTitle, STATUS_LABELS, categoryImage } from '../format.js';

const ACTION_LABELS = {
  confirmed: 'Confirm booking',
  in_progress: 'Car is in the bay',
  awaiting_parts: 'Waiting for parts',
  completed: 'Job done, ready to collect',
  cancelled: 'Cancel booking',
};

async function load(ref) {
  setState({ detail: { status: 'loading', error: null, booking: null } });
  try {
    const { booking } = await api.booking(ref);
    setState({ detail: { status: 'ready', booking } });
  } catch (err) {
    setState({ detail: { status: 'error', error: err.message, code: err.status } });
  }
}

function staffForm(b) {
  const options = b.allowed_next;
  if (!options.length) return h('p', { class: 'notice' }, `This job is ${STATUS_LABELS[b.status].toLowerCase()}. No further changes.`);
  const note = h('textarea', { class: 'textarea', name: 'note', maxlength: '500', placeholder: 'Shown to the customer on their tracker' });
  const radios = options.map((s, i) => h('label', { class: 'choice', for: `next-${s}` },
    h('input', { type: 'radio', name: 'status', value: s, id: `next-${s}`, checked: i === 0 }),
    h('span', { class: 'choice__box' }, h('span', { class: 'choice__title' }, ACTION_LABELS[s]), h('span', { class: 'choice__desc' }, `Status becomes “${STATUS_LABELS[s]}”`))));
  const submit = h('button', { class: 'btn btn--signal', type: 'submit' }, 'Update job');
  const form = h('form', { class: 'status-form', 'aria-labelledby': 'staff-h' },
    h('fieldset', { class: 'status-options' }, h('legend', { class: 'legend', style: 'margin-bottom:var(--s2)' }, 'Move job to'), radios),
    field({ id: 'note', label: 'Note (optional)', control: note }),
    submit);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const status = form.querySelector('input[name="status"]:checked')?.value;
    if (status === 'cancelled' && !(await confirmDialog({ title: `Cancel ${b.ref}?`, body: 'The customer will see the booking as cancelled and the slot is released.', confirmLabel: 'Cancel booking', danger: true }))) return;
    setBusy(submit, true, 'Saving…');
    try {
      await api.setStatus(b.ref, status, note.value);
      toast(`${b.ref} → ${STATUS_LABELS[status]}`);
      await load(b.ref);
    } catch (err) {
      setBusy(submit, false);
      toast(err.message, 'error');
      if (err.status === 409) load(b.ref); // someone else moved it; show the real state
    }
  });
  return form;
}

function ownerActions(b) {
  if (!b.allowed_next.includes('cancelled')) {
    return h('p', { class: 'hint' }, b.status === 'completed' || b.status === 'cancelled'
      ? 'This job is closed.' : 'Work has started, so the booking can no longer be cancelled online. Call the desk if plans change.');
  }
  const btn = h('button', { class: 'btn btn--ghost', type: 'button' }, 'Cancel this booking');
  btn.addEventListener('click', async () => {
    const ok = await confirmDialog({ title: `Cancel ${b.ref}?`, body: `Your ${b.slot} slot on ${formatDate(b.appointment_date)} will be released. This cannot be undone.`, confirmLabel: 'Yes, cancel it', danger: true });
    if (!ok) return;
    setBusy(btn, true, 'Cancelling…');
    try {
      await api.setStatus(b.ref, 'cancelled', 'Cancelled by customer.');
      toast(`${b.ref} cancelled.`);
      load(b.ref);
    } catch (err) {
      setBusy(btn, false);
      toast(err.message, 'error');
    }
  });
  return btn;
}

export default {
  title: 'Job',
  mount(root, state) {
    this.root = root;
    this.ref = state.route.params.ref;
    load(this.ref);
    return this;
  },
  update(state, prev) {
    const d = state.detail;
    if (prev && prev.detail === d) return;
    const isAdmin = state.user?.role === 'admin';
    const back = h('a', { class: 'back', href: isAdmin ? '#/admin' : '#/garage' }, icon('arrowLeft'), isAdmin ? 'Workshop board' : 'My garage');
    if (d.status === 'loading' || d.status === 'idle') return replace(this.root, back, h('div', { class: 'skeleton', style: 'height:320px' }));
    if (d.status === 'error') {
      return replace(this.root, back, h('div', { class: 'empty' }, h('h1', {}, d.code === 404 ? 'Job not found' : 'Could not load job'), h('p', { class: 'muted' }, d.error)));
    }
    const b = d.booking;
    const rows = [
      ['Job', jobTitle(b)],
      ['Car', `${b.vehicle.year} ${b.vehicle.make} ${b.vehicle.model}`],
      ['Plate', plateBadge(b.vehicle.plate)],
      ['Drop-off', `${formatDate(b.appointment_date)} · ${b.slot}`],
      b.service ? ['Time', formatDuration(b.service.duration_min)] : null,
      isAdmin && b.customer ? ['Customer', h('span', {}, b.customer.name, h('span', { class: 'cell-sub' }, b.customer.email))] : null,
    ].filter(Boolean);

    replace(this.root,
      back,
      h('div', { class: 'page-head', style: 'max-width:none' },
        h('div', { class: 'row' }, h('p', { class: 'overline' }, b.kind === 'repair' ? 'Repair request' : 'Scheduled service'), statusBadge(b.status)),
        h('h1', { class: 'mono', style: 'font-family:var(--font-mono);text-transform:none;font-weight:600' }, b.ref)),
      h('div', { class: 'detail-grid' },
        h('div', { class: 'stack', style: 'gap:var(--s5)' },
          h('section', { class: 'panel', 'aria-labelledby': 'prog-h' },
            h('div', { class: 'panel__head' }, h('h2', { id: 'prog-h', style: 'font-size:1.1rem' }, 'Progress')),
            h('div', { class: 'panel__body stack' },
              progressRail(b.status),
              b.description ? h('div', { class: 'stack', style: 'gap:4px' }, h('span', { class: 'ticket__label' }, b.kind === 'repair' ? 'Reported problem' : 'Customer notes'), h('p', {}, b.description)) : null)),
          h('section', { class: 'panel', 'aria-labelledby': 'tl-h' },
            h('div', { class: 'panel__head' }, h('h2', { id: 'tl-h', style: 'font-size:1.1rem' }, 'Job log')),
            h('div', { class: 'panel__body' },
              h('ol', { class: 'timeline' }, b.events.map((e) => h('li', { class: 'timeline__item' },
                h('span', { class: 'timeline__time' }, formatStamp(e.created_at)),
                h('div', { class: 'timeline__body' },
                  statusBadge(e.status),
                  e.note ? h('p', { class: 'timeline__note' }, e.note) : null,
                  h('span', { class: 'timeline__who' }, e.actor_role === 'admin' ? 'Workshop' : e.actor_name ?? '')))))))),
        h('aside', { class: 'stack', style: 'gap:var(--s5)' },
          h('div', { class: 'ticket' },
            photo(b.kind === 'repair' ? '/img/repair.webp' : categoryImage(b.service?.category), { cls: 'ticket__photo', width: 900, height: 600, eager: true }),
            h('div', { class: 'ticket__top' },
              h('span', { class: 'ticket__label' }, 'Job card'),
              h('dl', { class: 'ticket__rows' }, rows.map(([k, v]) => h('div', {}, h('dt', {}, k), h('dd', {}, v))))),
            h('div', { class: 'ticket__perf', 'aria-hidden': 'true' }),
            h('div', { class: 'ticket__bottom' },
              h('div', { class: 'ticket__total' }, h('span', {}, 'Estimate'), h('span', {}, b.service ? formatMoney(b.service.price) : 'After diagnosis')))),
          isAdmin
            ? h('section', { class: 'panel', 'aria-labelledby': 'staff-h' },
              h('div', { class: 'panel__head' }, h('h2', { id: 'staff-h', style: 'font-size:1.1rem' }, 'Workshop controls')),
              h('div', { class: 'panel__body' }, staffForm(b)))
            : h('div', { class: 'panel' }, h('div', { class: 'panel__body stack' }, ownerActions(b))))));
  },
};
