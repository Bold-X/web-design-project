// Regression test for defect D4: malformed addresses and cookies.
// Symptom: a broken %-sequence in the address or in any cookie was answered with 500, and the
// address "//" stopped the whole server, because it was parsed outside the error handling.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, client, SAM } from './helpers.js';

const BROKEN = '%E0%A4%A'; // an incomplete UTF-8 sequence: decodeURIComponent throws on it
let srv;
before(async () => { srv = await startServer(); });
after(async () => { await srv.close(); });

// The time limit makes the test fail, not hang, when the server never answers.
const get = (path, headers = {}) => fetch(srv.url + path, { headers, signal: AbortSignal.timeout(2000) });

test('D4: a malformed page address is a 400, not a 500', async () => {
  assert.equal((await get(`/${BROKEN}`)).status, 400);
});

test('D4: a malformed booking reference is a 400, not a 500', async () => {
  assert.equal((await get(`/api/bookings/${BROKEN}`)).status, 400);
});

test('D4: a malformed cookie is ignored and the session next to it still works', async () => {
  assert.equal((await get('/api/services', { Cookie: `carcare_sid=${BROKEN}` })).status, 200);
  const sam = client(srv.url);
  await sam.login(SAM);
  assert.equal((await get('/api/bookings', { Cookie: `other=${BROKEN}; ${sam.cookie}` })).status, 200);
});

test('D4: the address "//" is a 400 and the server keeps running', async () => {
  assert.equal((await get('//')).status, 400);
  assert.equal((await get('/api/services')).status, 200);
});
