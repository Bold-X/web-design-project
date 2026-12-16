// J2 — Book a service or submit a repair request. Local form state drives a live job-card preview
// and the slot board; the server makes the final decision (validation, date window, bay capacity).
import { api, ApiError } from '../api.js';
import { h, replace, photo, field, errorSummary, setBusy, toast } from '../dom.js';
import { formatMoney, formatDuration, formatDate, plateBadge } from '../format.js';

const SLOT_ORDER = ['08:00', '09:00', '10:00', '11:00', null, '13:00', '14:00', '15:00', '16:00'];

const pad = (n) => String(n).padStart(2, '0');
const localIso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const daysFromToday = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return localIso(d); };

export default {
  title: 'Book',
  mount(root, state) {
    const q = state.route.query;
    const v = this;
    v.root = root;
    v.form = {
      kind: q.get('kind') === 'repair' ? 'repair' : 'service',
      service_id: q.get('service') || '',
      vehicle_make: '', vehicle_model: '', vehicle_year: '', plate: '',
      appointment_date: '', slot: '', description: '',
    };
    v.errors = {};
    v.services = [];
    v.availability = { status: 'idle', slots: [], reason: null };
    v.lastVehicle = null;

    v.renderShell();
    v.loadServices();
    v.loadLastVehicle();
    return v;
  },

  async loadServices() {
    try {
      const { services } = await api.services({ sort: 'name' });
      this.services = services;
      if (this.form.service_id && !services.some((s) => String(s.id) === String(this.form.service_id))) this.form.service_id = '';
      this.renderServiceSelect();
      this.renderTicket();
    } catch (err) {
      toast(err.message, 'error');
    }
  },

  async loadLastVehicle() {
    try {
      const { bookings } = await api.bookings();
      const last = bookings.at(-1);
      if (last) {
        this.lastVehicle = last.vehicle;
        this.renderVehicleHint();
      }
    } catch { /* optional convenience only */ }
  },

  async loadAvailability() {
    const date = this.form.appointment_date;
    if (!date) { this.availability = { status: 'idle', slots: [] }; this.renderSlots(); return; }
    this.availability = { status: 'loading', slots: [] };
    this.renderSlots();
    try {
      const data = await api.availability(date);
      if (date !== this.form.appointment_date) return;
      this.availability = { status: 'ready', slots: data.slots, reason: data.reason };
      const chosen = data.slots.find((s) => s.slot === this.form.slot);
      if (!chosen || chosen.remaining === 0) this.form.slot = '';
    } catch (err) {
      this.availability = { status: 'error', slots: [], reason: err.message };
    }
    this.renderSlots();
    this.renderTicket();
  },

  set(name, value) {
    this.form[name] = value;
    if (this.errors[name]) this.clearError(name);
    this.renderTicket();
  },

  // Removes one field's error in place, without rebuilding the field (which would steal focus).
  clearError(name) {
    delete this.errors[name];
    const ctl = this.controls[name];
    ctl?.removeAttribute('aria-invalid');
    ctl?.removeAttribute('aria-describedby');
    document.getElementById(`${name}-error`)?.remove();
    replace(this.summary, errorSummary(this.errors));
  },

  renderShell() {
    const v = this;
    const f = v.form;
    const input = (name, attrs = {}) => {
      const el = h('input', { class: 'input', name, value: f[name], ...attrs });
      el.addEventListener('input', () => v.set(name, el.value));
      return el;
    };

    v.serviceSelect = h('select', { class: 'select', name: 'service_id' });
    v.serviceSelect.addEventListener('change', () => v.set('service_id', v.serviceSelect.value));

    const kindChoice = (value, title, desc) => {
      const radio = h('input', { type: 'radio', name: 'kind', value, checked: f.kind === value, id: `kind-${value}` });
      radio.addEventListener('change', () => { v.set('kind', value); v.renderKind(); });
      return h('label', { class: 'choice', for: `kind-${value}` }, radio,
        h('span', { class: 'choice__box' }, h('span', { class: 'choice__title' }, title), h('span', { class: 'choice__desc' }, desc)));
    };

    const date = input('appointment_date', { type: 'date', min: daysFromToday(1), max: daysFromToday(60), required: true });
    date.addEventListener('change', () => v.loadAvailability());

    v.description = h('textarea', { class: 'textarea', name: 'description', maxlength: '1000' });
    v.description.value = f.description;
    v.charCount = h('span', { class: 'char-count', 'aria-live': 'off' });
    v.description.addEventListener('input', () => { v.set('description', v.description.value); v.renderCount(); });

    v.fields = {
      service_id: () => field({ id: 'service_id', label: 'Service', control: v.serviceSelect, hint: null, error: v.errors.service_id }),
    };

    v.slotBox = h('div', { id: 'slot', tabindex: '-1' });
    v.vehicleHint = h('div', {});
    v.summary = h('div', {});
    v.ticket = h('div', { class: 'ticket', 'aria-live': 'polite' });

    v.controls = {
      vehicle_make: input('vehicle_make', { autocomplete: 'off', maxlength: '40', placeholder: 'Toyota' }),
      vehicle_model: input('vehicle_model', { autocomplete: 'off', maxlength: '40', placeholder: 'Corolla' }),
      vehicle_year: input('vehicle_year', { type: 'number', inputmode: 'numeric', min: '1980', max: String(new Date().getFullYear() + 1), placeholder: '2018' }),
      plate: input('plate', { class: 'input input--plate', autocomplete: 'off', maxlength: '12', placeholder: 'ABC 1234' }),
      appointment_date: date,
      description: v.description,
      service_id: v.serviceSelect,
    };

    v.formEl = h('form', { novalidate: true, 'aria-labelledby': 'book-h' },
      v.summary,
      h('fieldset', { class: 'form-section' },
        h('legend', { class: 'form-section__title' }, h('span', { class: 'step-no' }, '01'), 'What do you need?'),
        h('div', { class: 'choices' },
          kindChoice('service', 'Scheduled service', 'A job from the service menu at a fixed price.'),
          kindChoice('repair', 'Repair request', 'Something is wrong. Describe it and we diagnose.')),
        h('div', { 'data-slot': 'service' })),
      h('fieldset', { class: 'form-section' },
        h('legend', { class: 'form-section__title' }, h('span', { class: 'step-no' }, '02'), 'Your car'),
        v.vehicleHint,
        h('div', { class: 'grid-4', 'data-slot': 'vehicle' })),
      h('fieldset', { class: 'form-section' },
        h('legend', { class: 'form-section__title' }, h('span', { class: 'step-no' }, '03'), 'When'),
        h('div', { 'data-slot': 'date' }),
        h('div', { class: 'field' }, h('span', { class: 'legend', id: 'slot-label' }, 'Drop-off time'), h('p', { class: 'hint' }, 'Each slot has two service bays. Struck-through slots are full.'), v.slotBox)),
      h('fieldset', { class: 'form-section' },
        h('legend', { class: 'form-section__title' }, h('span', { class: 'step-no' }, '04'), h('span', { 'data-desc-title': '' }, 'Notes')),
        h('div', { 'data-slot': 'description' })),
      h('div', { class: 'row' }, h('button', { class: 'btn btn--signal', type: 'submit' }, 'Send booking'), h('a', { class: 'btn btn--ghost', href: '#/' }, 'Cancel')));
    v.formEl.addEventListener('submit', (e) => { e.preventDefault(); v.submit(); });

    replace(v.root,
      h('section', { class: 'banner', 'aria-labelledby': 'book-h' },
        v.bannerImg = photo('/img/maintenance.webp', { cls: 'banner__img', width: 900, height: 600, eager: true }),
        h('div', { class: 'banner__content' },
          h('p', { class: 'overline' }, 'New job card'),
          h('h1', { id: 'book-h' }, 'Book the workshop'),
          h('p', { class: 'lede' }, 'Bookings open from tomorrow up to 60 days ahead, Monday to Saturday.'))),
      h('div', { class: 'split split--book' },
        h('div', { class: 'panel' }, h('div', { class: 'panel__body' }, v.formEl)),
        h('aside', { class: 'sticky', 'aria-label': 'Job card preview' }, v.ticket)));

    v.renderFields();
    v.renderKind();
    v.renderSlots();
    v.renderCount();
  },

  renderFields() {
    const v = this;
    const e = v.errors;
    const slot = (name) => v.formEl.querySelector(`[data-slot="${name}"]`);
    replace(slot('vehicle'),
      field({ id: 'vehicle_make', label: 'Make', control: v.controls.vehicle_make, error: e.vehicle_make }),
      field({ id: 'vehicle_model', label: 'Model', control: v.controls.vehicle_model, error: e.vehicle_model }),
      field({ id: 'vehicle_year', label: 'Year', control: v.controls.vehicle_year, error: e.vehicle_year }),
      field({ id: 'plate', label: 'Plate', control: v.controls.plate, error: e.plate }));
    replace(slot('date'), field({ id: 'appointment_date', label: 'Date', control: v.controls.appointment_date, error: e.appointment_date }));
    const repair = v.form.kind === 'repair';
    replace(slot('description'), field({
      id: 'description',
      label: repair ? 'What is happening?' : 'Anything we should know? (optional)',
      hint: repair ? 'When does it happen, what does it sound or feel like, any warning lights. At least 15 characters.' : null,
      control: v.controls.description,
      error: e.description,
    }), v.charCount);
    replace(slot('service'), field({
      id: 'service_id',
      label: repair ? 'Related service (optional)' : 'Service',
      control: v.controls.service_id,
      error: e.service_id,
    }));
  },

  renderKind() {
    const title = this.formEl.querySelector('[data-desc-title]');
    title.textContent = this.form.kind === 'repair' ? 'The problem' : 'Notes';
    if (this.bannerImg) this.bannerImg.src = this.form.kind === 'repair' ? '/img/repair.webp' : '/img/maintenance.webp';
    this.renderServiceSelect();
    this.renderFields();
    this.renderTicket();
  },

  renderServiceSelect() {
    const v = this;
    const repair = v.form.kind === 'repair';
    replace(v.serviceSelect,
      h('option', { value: '' }, repair ? 'Not sure / diagnose it' : 'Choose a service…'),
      v.services.map((s) => h('option', { value: s.id, selected: String(s.id) === String(v.form.service_id) }, `${s.name} — ${formatMoney(s.price)}`)));
  },

  renderVehicleHint() {
    const v = this;
    const lv = v.lastVehicle;
    if (!lv) return replace(v.vehicleHint);
    const use = h('button', { class: 'btn btn--ghost btn--sm', type: 'button' }, 'Use this car');
    use.addEventListener('click', () => {
      for (const [k, val] of [['vehicle_make', lv.make], ['vehicle_model', lv.model], ['vehicle_year', String(lv.year)], ['plate', lv.plate]]) {
        v.controls[k].value = val;
        v.set(k, val);
      }
      replace(v.vehicleHint);
    });
    replace(v.vehicleHint, h('div', { class: 'row notice' }, h('span', {}, 'Last time you brought '), plateBadge(lv.plate), h('span', {}, `${lv.make} ${lv.model}`), use));
  },

  renderSlots() {
    const v = this;
    const a = v.availability;
    if (a.status === 'idle') return replace(v.slotBox, h('p', { class: 'notice' }, 'Pick a date to see free slots.'));
    if (a.status === 'loading') return replace(v.slotBox, h('div', { class: 'slots' }, SLOT_ORDER.filter(Boolean).map(() => h('div', { class: 'skeleton', style: 'height:58px' }))));
    if (a.status === 'error' || a.reason) return replace(v.slotBox, h('p', { class: 'notice notice--warn', role: 'status' }, a.reason || 'Could not load slots.'));
    const radios = SLOT_ORDER.map((slot) => {
      if (!slot) return h('div', { class: 'slot--lunch', 'aria-hidden': 'true' }, 'Lunch 12:00 – 13:00');
      const info = a.slots.find((s) => s.slot === slot) || { remaining: 0 };
      const id = `slot-${slot.replace(':', '')}`;
      const radio = h('input', { type: 'radio', name: 'slot', value: slot, id, disabled: info.remaining === 0, checked: v.form.slot === slot });
      radio.addEventListener('change', () => v.set('slot', slot));
      return h('label', { class: 'slot', for: id }, radio,
        h('span', { class: 'slot__box' },
          h('span', { class: 'slot__time' }, slot),
          h('span', { class: 'slot__cap' }, info.remaining === 0 ? 'Full' : `${info.remaining} bay${info.remaining > 1 ? 's' : ''} free`)));
    });
    replace(v.slotBox,
      h('div', { class: 'slots', role: 'radiogroup', 'aria-labelledby': 'slot-label', 'aria-describedby': v.errors.slot ? 'slot-error' : null }, radios),
      v.errors.slot ? h('p', { class: 'field-error', id: 'slot-error' }, v.errors.slot) : null);
  },

  renderCount() {
    const n = this.form.description.trim().length;
    const min = this.form.kind === 'repair' ? 15 : 0;
    this.charCount.textContent = min && n < min ? `${n} / ${min} min` : `${n} / 1000`;
  },

  renderTicket() {
    const v = this;
    const f = v.form;
    const svc = v.services.find((s) => String(s.id) === String(f.service_id));
    const ph = (text) => h('span', { class: 'placeholder' }, text);
    const vehicle = [f.vehicle_year, f.vehicle_make, f.vehicle_model].filter(Boolean).join(' ');
    replace(v.ticket,
      h('div', { class: 'ticket__top' },
        h('span', { class: 'ticket__label' }, 'Job card · draft'),
        h('span', { class: 'ticket__ref' }, 'CC-····'),
        h('dl', { class: 'ticket__rows' },
          h('div', {}, h('dt', {}, 'Job'), h('dd', {}, f.kind === 'repair' ? (svc ? `Repair · ${svc.name}` : 'Repair request (diagnosis)') : svc ? svc.name : ph('Choose a service'))),
          h('div', {}, h('dt', {}, 'Car'), h('dd', {}, vehicle || ph('Make, model, year'))),
          h('div', {}, h('dt', {}, 'Plate'), h('dd', {}, f.plate.trim() ? plateBadge(f.plate.trim().toUpperCase()) : ph('—'))),
          h('div', {}, h('dt', {}, 'Drop-off'), h('dd', {}, f.appointment_date ? `${formatDate(f.appointment_date)}${f.slot ? ` · ${f.slot}` : ''}` : ph('Date and time'))),
          svc ? h('div', {}, h('dt', {}, 'Time'), h('dd', {}, formatDuration(svc.duration_min))) : null)),
      h('div', { class: 'ticket__perf', 'aria-hidden': 'true' }),
      h('div', { class: 'ticket__bottom' },
        h('div', { class: 'ticket__total' }, h('span', {}, 'Estimate'), h('span', {}, svc ? formatMoney(svc.price) : f.kind === 'repair' ? 'After diagnosis' : '—')),
        h('p', { class: 'hint' }, 'Pay at collection. Extra work is always approved by you first.')));
  },

  renderErrors() {
    this.renderFields();
    this.renderSlots();
    replace(this.summary, errorSummary(this.errors));
  },

  clientCheck() {
    const f = this.form;
    const e = {};
    if (f.kind === 'service' && !f.service_id) e.service_id = 'Choose a service from the menu.';
    if (!f.vehicle_make.trim()) e.vehicle_make = 'Make is required.';
    if (!f.vehicle_model.trim()) e.vehicle_model = 'Model is required.';
    if (!f.vehicle_year) e.vehicle_year = 'Year is required.';
    if (!f.plate.trim()) e.plate = 'Plate is required.';
    if (!f.appointment_date) e.appointment_date = 'Choose a date.';
    else if (!f.slot) e.slot = 'Choose a drop-off time.';
    if (f.kind === 'repair' && f.description.trim().length < 15) e.description = 'Describe the problem in at least 15 characters.';
    return e;
  },

  async submit() {
    const v = this;
    v.errors = v.clientCheck();
    if (Object.keys(v.errors).length) {
      v.renderErrors();
      v.summary.querySelector('.error-summary')?.focus();
      return;
    }
    const btn = v.formEl.querySelector('button[type="submit"]');
    setBusy(btn, true, 'Sending…');
    const f = v.form;
    try {
      const { booking } = await api.createBooking({
        kind: f.kind,
        service_id: f.service_id ? Number(f.service_id) : null,
        vehicle_make: f.vehicle_make,
        vehicle_model: f.vehicle_model,
        vehicle_year: Number(f.vehicle_year),
        plate: f.plate,
        appointment_date: f.appointment_date,
        slot: f.slot,
        description: f.description,
      });
      v.renderDone(booking);
    } catch (err) {
      setBusy(btn, false);
      if (err instanceof ApiError && (err.status === 422 || err.status === 409) && Object.keys(err.fields).length) {
        v.errors = err.fields;
        if (err.status === 409) v.loadAvailability();
        v.renderErrors();
        v.summary.querySelector('.error-summary')?.focus();
      } else {
        toast(err.message, 'error');
      }
    }
  },

  renderDone(b) {
    replace(this.root,
      h('div', { class: 'page-head' },
        h('p', { class: 'overline' }, 'Booking received'),
        h('h1', { tabindex: '-1', 'data-focus': '' }, 'You are on the board'),
        h('p', { class: 'lede' }, 'The workshop desk will confirm your slot. Keep the reference below; you can follow the job from My garage.')),
      h('div', { class: 'split split--book' },
        h('div', { class: 'ticket' },
          h('div', { class: 'ticket__top' },
            h('span', { class: 'ticket__label' }, 'Job card'),
            h('span', { class: 'ticket__ref' }, b.ref),
            h('dl', { class: 'ticket__rows' },
              h('div', {}, h('dt', {}, 'Job'), h('dd', {}, b.service ? b.service.name : 'Repair request')),
              h('div', {}, h('dt', {}, 'Car'), h('dd', {}, `${b.vehicle.year} ${b.vehicle.make} ${b.vehicle.model}`)),
              h('div', {}, h('dt', {}, 'Plate'), h('dd', {}, plateBadge(b.vehicle.plate))),
              h('div', {}, h('dt', {}, 'Drop-off'), h('dd', {}, `${formatDate(b.appointment_date)} · ${b.slot}`)))),
          h('div', { class: 'ticket__perf', 'aria-hidden': 'true' }),
          h('div', { class: 'ticket__bottom row' },
            h('a', { class: 'btn btn--signal', href: `#/booking/${b.ref}` }, 'Track this job'),
            h('a', { class: 'btn btn--ghost', href: '#/garage' }, 'My garage'))),
        h('div', {})));
    this.root.querySelector('[data-focus]')?.focus();
    toast(`Booking ${b.ref} saved.`);
  },
};
