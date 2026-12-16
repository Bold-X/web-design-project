// Captures UI screenshots at wide and narrow widths with headless Chrome/Edge over the DevTools protocol.
// Uses a temporary database with demo data, so data/carcare.db is untouched.
// Usage: npm run capture-ui            (set CHROME_PATH if Chrome/Edge is not found automatically)
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb } from '../server/db.js';
import { createApp } from '../server/app.js';
import { seedIfEmpty } from '../server/seed.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'evidence', 'ui');
mkdirSync(out, { recursive: true });

const CANDIDATES = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser',
].filter(Boolean);
const browserPath = CANDIDATES.find((p) => existsSync(p));
if (!browserPath) { console.error('No Chrome/Edge found. Set CHROME_PATH.'); process.exit(1); }

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const dir = mkdtempSync(join(tmpdir(), 'carcare-ui-'));
  process.env.SEED_ADMIN_PASSWORD = 'ui-admin-pass-1';
  process.env.SEED_CUSTOMER_PASSWORD = 'ui-sam-pass-1';
  const db = openDb(join(dir, 'ui.db'));
  seedIfEmpty(db, { quiet: true, writeCredentials: false });
  const server = createServer(createApp(db, { logger: { info() {}, error() {} } }));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;

  const login = async (email, password) => {
    const r = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CarCare': '1' }, body: JSON.stringify({ email, password }) });
    return r.headers.get('set-cookie').split(';')[0].split('=')[1];
  };
  const samCookie = await login('sam@carcare.local', 'ui-sam-pass-1');
  const adminCookie = await login('admin@carcare.local', 'ui-admin-pass-1');

  const port = 9300 + Math.floor(Math.random() * 500);
  const chrome = spawn(browserPath, [`--remote-debugging-port=${port}`, '--headless=new', '--no-first-run', '--no-default-browser-check',
    `--user-data-dir=${join(dir, 'profile')}`, '--hide-scrollbars', 'about:blank'], { stdio: 'ignore' });

  let targets;
  for (let i = 0; i < 50 && !targets; i++) {
    await sleep(200);
    try { targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); } catch { /* not up yet */ }
  }
  const page = targets.find((t) => t.type === 'page');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener('open', r, { once: true }));
  let seq = 0;
  const pending = new Map();
  ws.addEventListener('message', (e) => {
    const msg = JSON.parse(e.data);
    if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
  });
  const send = (method, params = {}) => new Promise((resolve) => { const id = ++seq; pending.set(id, resolve); ws.send(JSON.stringify({ id, method, params })); });

  await send('Page.enable');
  await send('Network.enable');

  const setUser = async (cookie) => {
    await send('Network.clearBrowserCookies');
    if (cookie) await send('Network.setCookie', { name: 'carcare_sid', value: cookie, url: base, httpOnly: true, sameSite: 'Strict' });
  };
  const shot = async (name, hash, { width = 1280, height = 900, mobile = false, full = true, script } = {}) => {
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile });
    await send('Page.navigate', { url: 'about:blank' }); // force a full load so session cookies are re-read
    await sleep(150);
    await send('Page.navigate', { url: `${base}/${hash}` });
    await sleep(1600);
    if (script) { await send('Runtime.evaluate', { expression: script, awaitPromise: true }); await sleep(900); }
    const shotMsg = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: full });
    if (!shotMsg.result) throw new Error(`${name}: ${JSON.stringify(shotMsg.error)}`);
    const { result } = shotMsg;
    writeFileSync(join(out, `${name}.png`), Buffer.from(result.data, 'base64'));
    console.log(`  evidence/ui/${name}.png`);
  };

  await setUser(null);
  await shot('01-service-menu-desktop', '#/');
  await shot('02-service-menu-mobile', '#/', { width: 390, height: 844, mobile: true });
  await shot('03-service-search-brake', '#/?q=brake');
  await shot('04-service-detail-dialog', '#/', { full: false, script: "document.querySelector('.menu__name').click()" });
  await shot('05-login-error', '#/login', { full: false, script: "document.getElementById('email').value='sam@carcare.local';document.getElementById('password').value='wrong-pass-1';document.querySelector('form button[type=submit]').click()" });

  await setUser(samCookie);
  await shot('06-book-form-validation', '#/book?service=4', { script: "document.querySelector('form button[type=submit]').click()" });
  await shot('07-book-form-mobile', '#/book?kind=repair', { width: 390, height: 844, mobile: true });
  await shot('08-my-garage', '#/garage');
  await shot('09-job-tracker-customer', '#/booking/CC-1002');

  await setUser(adminCookie);
  await shot('10-workshop-board-desktop', '#/admin');
  await shot('11-workshop-board-mobile', '#/admin', { width: 390, height: 844, mobile: true });
  await shot('12-job-staff-controls', '#/booking/CC-1004');
  await shot('13-menu-editor', '#/admin/services');
  await shot('14-menu-editor-validation', '#/admin/services', { full: false, script: "document.querySelector('.page-head .btn--signal').click(); setTimeout(()=>document.querySelector('dialog form button[type=submit]').click(), 300)" });

  ws.close();
  chrome.kill();
  await new Promise((r) => server.close(r));
  db.close();
  await sleep(500);
  try { rmSync(dir, { recursive: true, force: true }); } catch { /* browser may still hold the profile on Windows */ }
}

main().catch((err) => { console.error(err); process.exit(1); });
