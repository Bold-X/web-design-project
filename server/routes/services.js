import { HttpError, readJson, validationError } from '../http.js';
import { validateService, hasErrors, CATEGORIES } from '../validation.js';
import { requireAdmin } from '../auth.js';

const SORTS = {
  name: 'name COLLATE NOCASE ASC',
  price_asc: 'price_cents ASC, name ASC',
  price_desc: 'price_cents DESC, name ASC',
  duration: 'duration_min ASC, name ASC',
};

export const toService = (r) => ({
  id: r.id,
  name: r.name,
  category: r.category,
  description: r.description,
  price: r.price_cents / 100,
  duration_min: r.duration_min,
  active: r.active === 1,
  updated_at: r.updated_at,
});

const parseId = (raw) => {
  const id = Number(raw);
  if (!Number.isInteger(id) || id < 1) throw new HttpError(404, 'Service not found.');
  return id;
};

function loadService(db, id) {
  const row = db.prepare('SELECT * FROM services WHERE id = ?').get(id);
  if (!row) throw new HttpError(404, 'Service not found.');
  return row;
}

function uniqueNameConflict(err) {
  if (String(err.message).includes('UNIQUE constraint failed: services.name')) {
    return new HttpError(409, 'A service with this name already exists.', { name: 'Name is already used by another service.' });
  }
  return err;
}

export default [
  ['GET', '/api/services', async (ctx) => {
    const q = (ctx.query.get('q') || '').trim().slice(0, 60);
    const category = ctx.query.get('category') || '';
    const sort = SORTS[ctx.query.get('sort')] ? ctx.query.get('sort') : 'name';
    const includeInactive = ctx.query.get('all') === '1' && ctx.user?.role === 'admin';

    if (category && !CATEGORIES.includes(category)) throw new HttpError(400, 'Unknown category.');

    const where = [];
    const params = [];
    if (!includeInactive) where.push('active = 1');
    if (category) { where.push('category = ?'); params.push(category); }
    if (q) {
      // Escape LIKE wildcards so user input is matched literally.
      const like = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
      where.push("(name LIKE ? ESCAPE '\\' OR description LIKE ? ESCAPE '\\')");
      params.push(like, like);
    }
    const sql = `SELECT * FROM services ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY ${SORTS[sort]}`;
    const rows = ctx.db.prepare(sql).all(...params);
    return { status: 200, body: { services: rows.map(toService), categories: CATEGORIES } };
  }],

  ['GET', '/api/services/:id', async (ctx) => {
    const row = loadService(ctx.db, parseId(ctx.params.id));
    if (!row.active && ctx.user?.role !== 'admin') throw new HttpError(404, 'Service not found.');
    return { status: 200, body: { service: toService(row) } };
  }],

  ['POST', '/api/services', async (ctx) => {
    requireAdmin(ctx);
    const { value, errors } = validateService(await readJson(ctx.req));
    if (hasErrors(errors)) throw validationError(errors);
    try {
      const { lastInsertRowid } = ctx.db.prepare(`
        INSERT INTO services (name, category, description, price_cents, duration_min, active)
        VALUES (?, ?, ?, ?, ?, ?)`).run(value.name, value.category, value.description, value.price_cents, value.duration_min, value.active);
      return { status: 201, body: { service: toService(loadService(ctx.db, Number(lastInsertRowid))) } };
    } catch (err) { throw uniqueNameConflict(err); }
  }],

  ['PUT', '/api/services/:id', async (ctx) => {
    requireAdmin(ctx);
    const id = parseId(ctx.params.id);
    loadService(ctx.db, id);
    const { value, errors } = validateService(await readJson(ctx.req));
    if (hasErrors(errors)) throw validationError(errors);
    try {
      ctx.db.prepare(`
        UPDATE services SET name = ?, category = ?, description = ?, price_cents = ?, duration_min = ?, active = ?,
          updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
        WHERE id = ?`).run(value.name, value.category, value.description, value.price_cents, value.duration_min, value.active, id);
    } catch (err) { throw uniqueNameConflict(err); }
    return { status: 200, body: { service: toService(loadService(ctx.db, id)) } };
  }],

  ['DELETE', '/api/services/:id', async (ctx) => {
    requireAdmin(ctx);
    const id = parseId(ctx.params.id);
    loadService(ctx.db, id);
    const { n } = ctx.db.prepare('SELECT COUNT(*) AS n FROM bookings WHERE service_id = ?').get(id);
    if (n > 0) {
      throw new HttpError(409, `This service has ${n} booking${n === 1 ? '' : 's'} on record. Archive it instead of deleting.`);
    }
    ctx.db.prepare('DELETE FROM services WHERE id = ?').run(id);
    return { status: 204 };
  }],
];
