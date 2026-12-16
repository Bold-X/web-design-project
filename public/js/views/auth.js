// Sign-in and registration. After success the user goes back to where they were heading (?next=).
import { api, ApiError } from '../api.js';
import { setState } from '../store.js';
import { go } from '../router.js';
import { h, replace, icon, photo, field, errorSummary, setBusy, toast } from '../dom.js';

// Only allow in-app hash paths as redirect targets (no open redirect).
function safeNext(query, user) {
  const next = query.get('next') || '';
  if (/^\/[A-Za-z0-9/_?=&.-]*$/.test(next) && !next.startsWith('//')) return next;
  return user.role === 'admin' ? '/admin' : '/garage';
}

function authForm({ root, state, title, overline, intro, fields, submitLabel, submit, footer }) {
  const summary = h('div', {});
  const holder = h('div', { class: 'stack' });
  const btn = h('button', { class: 'btn btn--signal', type: 'submit' }, submitLabel);
  const render = (errors = {}) => replace(holder, fields.map((f) => field({ ...f, error: errors[f.key] })));
  const form = h('form', { novalidate: true }, summary, holder, btn);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    setBusy(btn, true, 'Checking…');
    try {
      const { user } = await submit(Object.fromEntries(fields.map((f) => [f.key, f.control.value])));
      toast(`Signed in as ${user.name}.`);
      setState({ user });
      go(safeNext(state.route.query, user));
    } catch (err) {
      setBusy(btn, false);
      const errors = err instanceof ApiError ? err.fields : {};
      render(errors);
      const listed = Object.keys(errors).length ? errors : { [fields[0].key]: err.message };
      replace(summary, errorSummary(listed));
      summary.querySelector('.error-summary')?.focus();
    }
  });
  render();
  replace(root, h('div', { class: 'auth-split' },
    h('div', { class: 'auth-photo' },
      photo('/img/night.webp', { width: 1200, height: 1400, eager: true }),
      h('p', { class: 'auth-photo__quote' }, 'Drop the keys in the morning. Follow the job from anywhere.'),
      h('ul', { class: 'auth-photo__list' },
        h('li', {}, icon('check'), 'See every status change and mechanic note'),
        h('li', {}, icon('check'), 'Extra work is quoted before it starts'),
        h('li', {}, icon('check'), 'All your cars and bookings in one place'))),
    h('div', { class: 'auth' },
      h('div', { class: 'page-head' }, h('p', { class: 'overline' }, overline), h('h1', {}, title), h('p', { class: 'lede' }, intro)),
      form, footer)));
  fields[0].control.focus();
}

export const loginView = {
  title: 'Sign in',
  mount(root, state) {
    if (state.user) { go(safeNext(state.route.query, state.user)); return {}; }
    const email = h('input', { class: 'input', type: 'email', name: 'email', autocomplete: 'username', required: true });
    const password = h('input', { class: 'input', type: 'password', name: 'password', autocomplete: 'current-password', required: true });
    authForm({
      root, state,
      overline: 'Customers & staff',
      title: 'Sign in',
      intro: 'Sign in to book, track your car, or run the workshop board.',
      submitLabel: 'Sign in',
      fields: [
        { key: 'email', id: 'email', label: 'Email', control: email },
        { key: 'password', id: 'password', label: 'Password', control: password },
      ],
      submit: (d) => api.login(d.email, d.password),
      footer: h('p', { class: 'hint', style: 'margin-top:var(--s4)' }, 'New here? ', h('a', { href: `#/register${state.route.query.get('next') ? `?next=${encodeURIComponent(state.route.query.get('next'))}` : ''}` }, 'Create an account')),
    });
    return {};
  },
};

export const registerView = {
  title: 'Create account',
  mount(root, state) {
    if (state.user) { go('/garage'); return {}; }
    const name = h('input', { class: 'input', name: 'name', autocomplete: 'name', maxlength: '80', required: true });
    const email = h('input', { class: 'input', type: 'email', name: 'email', autocomplete: 'email', required: true });
    const password = h('input', { class: 'input', type: 'password', name: 'password', autocomplete: 'new-password', minlength: '8', required: true });
    authForm({
      root, state,
      overline: 'Car owners',
      title: 'Create account',
      intro: 'One account for all your cars and bookings.',
      submitLabel: 'Create account',
      fields: [
        { key: 'name', id: 'name', label: 'Full name', control: name },
        { key: 'email', id: 'email', label: 'Email', control: email },
        { key: 'password', id: 'password', label: 'Password', hint: 'At least 8 characters, with a letter and a number.', control: password },
      ],
      submit: (d) => api.register(d),
      footer: h('p', { class: 'hint', style: 'margin-top:var(--s4)' }, 'Already registered? ', h('a', { href: '#/login' }, 'Sign in')),
    });
    return {};
  },
};
