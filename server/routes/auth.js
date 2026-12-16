import { HttpError, readJson, validationError } from '../http.js';
import { validateRegister, validateLogin, hasErrors } from '../validation.js';
import {
  hashPassword, verifyPassword, verifyAgainstDummy, createSession, destroySession,
  sessionCookie, clearCookie,
} from '../auth.js';

export default [
  ['POST', '/api/auth/register', async (ctx) => {
    const { value, errors } = validateRegister(await readJson(ctx.req));
    if (hasErrors(errors)) throw validationError(errors);
    const exists = ctx.db.prepare('SELECT 1 FROM users WHERE email = ?').get(value.email);
    if (exists) throw new HttpError(409, 'An account with this email already exists.', { email: 'This email is already registered.' });
    const { lastInsertRowid } = ctx.db
      .prepare("INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, 'customer')")
      .run(value.name, value.email, hashPassword(value.password));
    const id = Number(lastInsertRowid);
    const { token, maxAge } = createSession(ctx.db, id);
    return {
      status: 201,
      headers: { 'Set-Cookie': sessionCookie(token, maxAge) },
      body: { user: { id, name: value.name, email: value.email, role: 'customer' } },
    };
  }],

  ['POST', '/api/auth/login', async (ctx) => {
    const { value, errors } = validateLogin(await readJson(ctx.req));
    if (hasErrors(errors)) throw validationError(errors);
    ctx.limiter.check(ctx.ip, value.email);
    const row = ctx.db.prepare('SELECT id, name, email, role, password_hash FROM users WHERE email = ?').get(value.email);
    let ok = false;
    if (row) ok = verifyPassword(value.password, row.password_hash);
    else verifyAgainstDummy(value.password); // spend the same time as a real check
    if (!ok) {
      ctx.limiter.fail(ctx.ip, value.email);
      // Same message whether the email exists or not, so accounts cannot be enumerated.
      throw new HttpError(401, 'Email or password is incorrect.');
    }
    ctx.limiter.reset(ctx.ip, value.email);
    const { token, maxAge } = createSession(ctx.db, row.id);
    return {
      status: 200,
      headers: { 'Set-Cookie': sessionCookie(token, maxAge) },
      body: { user: { id: row.id, name: row.name, email: row.email, role: row.role } },
    };
  }],

  ['POST', '/api/auth/logout', async (ctx) => {
    destroySession(ctx.db, ctx.req);
    return { status: 204, headers: { 'Set-Cookie': clearCookie() } };
  }],

  ['GET', '/api/auth/me', async (ctx) => ({ status: 200, body: { user: ctx.user } })],
];
