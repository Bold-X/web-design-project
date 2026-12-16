// Entry point: checks the session, owns the router and the top navigation, and mounts one view at a time.
import { api } from './api.js';
import { getState, setState, subscribe } from './store.js';
import { parseHash, ACCESS, go } from './router.js';
import { h, replace, toast } from './dom.js';
import catalogView from './views/catalog.js';
import bookView from './views/book.js';
import garageView from './views/garage.js';
import detailView from './views/detail.js';
import boardView from './views/board.js';
import menuAdminView from './views/menu-admin.js';
import { loginView, registerView } from './views/auth.js';

const VIEWS = {
  catalog: catalogView,
  book: bookView,
  garage: garageView,
  detail: detailView,
  board: boardView,
  menuAdmin: menuAdminView,
  login: loginView,
  register: registerView,
  notFound: {
    title: 'Not found',
    mount(root) {
      replace(root, h('div', { class: 'empty' }, h('h1', {}, 'Wrong turn'), h('p', { class: 'muted' }, 'That page does not exist.'), h('a', { class: 'btn', href: '#/' }, 'Back to the service menu')));
      return {};
    },
  },
};

const viewRoot = document.getElementById('view');
const navList = document.querySelector('[data-nav]');
const navEl = document.getElementById('site-nav');
const navToggle = document.querySelector('.nav-toggle');
let mounted = null;
let mountedName = null;
let mountedKey = null;

export async function signOut() {
  try { await api.logout(); } catch { /* session is gone either way */ }
  history.replaceState(null, '', '#/');
  setState({
    user: null, route: parseHash('#/'),
    garage: { status: 'idle', items: [] }, board: { status: 'idle', items: [] }, detail: { status: 'idle', booking: null },
  });
  toast('Signed out.');
}

function renderNav(state) {
  const { user, route } = state;
  const link = (href, label, names) => h('li', {}, h('a', {
    class: 'nav__link', href, 'aria-current': names.includes(route.name) ? 'page' : null,
  }, label));
  const items = [link('#/', 'Service menu', ['catalog'])];
  if (!user || user.role === 'customer') {
    items.push(link('#/book', 'Book', ['book']));
    items.push(link('#/garage', 'My garage', ['garage', 'detail']));
  }
  if (user?.role === 'admin') {
    items.push(link('#/admin', 'Workshop board', ['board', 'detail']));
    items.push(link('#/admin/services', 'Menu editor', ['menuAdmin']));
  }
  if (user) {
    items.push(h('li', { class: 'nav__user' }, `${user.name}${user.role === 'admin' ? ' · staff' : ''}`));
    items.push(h('li', {}, h('button', { class: 'nav__btn', type: 'button', onclick: signOut }, 'Sign out')));
  } else {
    items.push(link('#/login', 'Sign in', ['login', 'register']));
  }
  replace(navList, items);
}

function mountRoute(state) {
  const { route, user } = state;
  const need = ACCESS[route.name];
  if (need && !user) {
    go(`/login?next=${encodeURIComponent(route.path)}`);
    return;
  }
  if (need === 'admin' && user.role !== 'admin') {
    toast('That area is for workshop staff.', 'error');
    go('/');
    return;
  }
  const key = `${route.name}|${route.path}|${user?.id ?? ''}`;
  if (key === mountedKey) return;
  mounted?.unmount?.();
  mountedName = route.name;
  mountedKey = key;
  const view = VIEWS[route.name];
  document.title = `${view.title ?? 'CarCare'} · CarCare`;
  viewRoot.replaceChildren();
  mounted = view.mount(viewRoot, state) || {};
  mounted.update?.(getState(), null);
}

subscribe((state, prev) => {
  if (state.user !== prev.user || state.route !== prev.route) renderNav(state);
  if (!state.authChecked) return;
  if (state.route !== prev.route || state.user !== prev.user || prev.authChecked !== state.authChecked) {
    const routeChanged = state.route !== prev.route;
    mountRoute(state);
    if (routeChanged && prev.authChecked) {
      document.getElementById('main').focus({ preventScroll: true });
      window.scrollTo(0, 0);
    }
    return;
  }
  if (mountedName === state.route.name) mounted?.update?.(state, prev);
});

window.addEventListener('hashchange', () => {
  // Dialogs belong to the view that opened them; close them when the route changes (e.g. Back button).
  for (const dlg of document.querySelectorAll('dialog[open]')) dlg.close();
  navEl.dataset.open = 'false';
  navToggle.setAttribute('aria-expanded', 'false');
  setState({ route: parseHash() });
});

navToggle.addEventListener('click', () => {
  const open = navEl.dataset.open !== 'true';
  navEl.dataset.open = String(open);
  navToggle.setAttribute('aria-expanded', String(open));
});

(async function start() {
  setState({ route: parseHash() });
  try {
    const { user } = await api.me();
    setState({ user, authChecked: true });
  } catch {
    setState({ user: null, authChecked: true });
    toast('Could not reach the CarCare server.', 'error');
  }
})();
