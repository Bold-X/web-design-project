// Hash router: "#/booking/CC-1004?x=1" -> { name: 'detail', params: { ref: 'CC-1004' }, query }.
// Hash routes give deep links and a working Back button without server configuration.

const ROUTES = [
  ['catalog', /^\/?$/],
  ['book', /^\/book$/],
  ['garage', /^\/garage$/],
  ['detail', /^\/booking\/(?<ref>[A-Za-z0-9-]+)$/],
  ['board', /^\/admin$/],
  ['menuAdmin', /^\/admin\/services$/],
  ['login', /^\/login$/],
  ['register', /^\/register$/],
];

export const ACCESS = {
  book: 'user', garage: 'user', detail: 'user', board: 'admin', menuAdmin: 'admin',
};

export function parseHash(hash = location.hash) {
  const raw = hash.replace(/^#/, '') || '/';
  const [path, search = ''] = raw.split('?');
  const query = new URLSearchParams(search);
  for (const [name, re] of ROUTES) {
    const m = re.exec(path);
    if (m) return { name, params: { ...(m.groups || {}) }, query, path: raw };
  }
  return { name: 'notFound', params: {}, query, path: raw };
}

export const go = (path) => { location.hash = path; };
