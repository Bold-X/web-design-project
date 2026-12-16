// Seed data: service menu, one workshop admin, one demo customer and a few bookings.
// Passwords are never committed: they come from SEED_ADMIN_PASSWORD / SEED_CUSTOMER_PASSWORD,
// or are generated and written to data/dev-credentials.txt (git-ignored).
import { randomBytes } from 'node:crypto';
import { writeFileSync, rmSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb, DEFAULT_DB_PATH, bookingRef } from './db.js';
import { hashPassword } from './auth.js';
import { shopToday, addDays, isClosedDay } from './rules.js';

const here = dirname(fileURLToPath(import.meta.url));
const CREDENTIALS_FILE = join(here, '..', 'data', 'dev-credentials.txt');

export const SERVICES = [
  ['Oil & filter change', 'maintenance', 'Drain and refill with manufacturer-grade oil, new oil filter, top up washer fluid, 21-point visual check.', 45, 45],
  ['Full service', 'maintenance', 'Oil and filter, air and cabin filters, spark plugs as scheduled, fluid levels, lights, wipers and a written health report.', 189, 180],
  ['Coolant flush', 'maintenance', 'Drain old coolant, flush the system, refill with the correct mix and pressure-test for leaks.', 79, 60],
  ['Brake pad replacement (axle)', 'brakes', 'New pads on one axle, caliper slide clean and lube, disc thickness measured, test drive.', 120, 90],
  ['Brake fluid change', 'brakes', 'Full flush and bleed with DOT 4 fluid. Recommended every two years.', 65, 45],
  ['Disc & pad set (axle)', 'brakes', 'Replace discs and pads on one axle, hub faces cleaned, bedding-in procedure.', 260, 120],
  ['Timing belt replacement', 'engine', 'Timing belt, tensioner and idler kit fitted to spec. Water pump quoted separately if due.', 420, 240],
  ['Engine diagnostic scan', 'diagnostics', 'OBD-II fault read, live data review and a plain-language summary of what the codes mean.', 40, 30],
  ['Check-engine light investigation', 'diagnostics', 'Scan plus hands-on testing to find the actual cause behind a warning light, not just the code.', 95, 60],
  ['Tyre fitting & balancing (4)', 'tyres', 'Fit four customer-supplied tyres, new valves, wheel balancing and pressure set.', 60, 60],
  ['Wheel alignment', 'tyres', 'Four-wheel laser alignment with before/after printout.', 70, 45],
  ['Battery test & replacement', 'electrical', 'Load test battery and charging system; fit a new battery if it fails, with memory saver.', 35, 30],
  ['A/C regas', 'electrical', 'Recover, vacuum test and recharge the air-con system with the correct refrigerant weight.', 85, 60],
  ['Winter tyre storage', 'tyres', 'Seasonal swap and storage of one set of wheels. Archived for the summer season.', 50, 30, 0],
];

function credential(envName) {
  return process.env[envName] || `${randomBytes(6).toString('base64url')}7a`;
}

export function seedIfEmpty(db, { quiet = false, samples = true, writeCredentials = true } = {}) {
  const { n } = db.prepare('SELECT COUNT(*) AS n FROM users').get();
  if (n > 0) return null;

  const adminPass = credential('SEED_ADMIN_PASSWORD');
  const customerPass = credential('SEED_CUSTOMER_PASSWORD');

  db.exec('BEGIN');
  try {
    const insUser = db.prepare('INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, ?)');
    insUser.run('Workshop Desk', 'admin@carcare.local', hashPassword(adminPass), 'admin');
    const customerId = Number(insUser.run('Sam Rivera', 'sam@carcare.local', hashPassword(customerPass), 'customer').lastInsertRowid);
    const otherId = Number(insUser.run('Noor Haddad', 'noor@carcare.local', hashPassword(credential('SEED_OTHER_PASSWORD')), 'customer').lastInsertRowid);

    const insSvc = db.prepare('INSERT INTO services (name, category, description, price_cents, duration_min, active) VALUES (?, ?, ?, ?, ?, ?)');
    for (const [name, cat, desc, price, dur, active = 1] of SERVICES) insSvc.run(name, cat, desc, price * 100, dur, active);

    // Sample jobs spread over the next working days.
    const days = [];
    for (let d = 1; days.length < 4; d++) {
      const date = addDays(shopToday(), d);
      if (!isClosedDay(date)) days.push(date);
    }
    const insBooking = db.prepare(`INSERT INTO bookings (user_id, kind, service_id, vehicle_make, vehicle_model, vehicle_year, plate,
      appointment_date, slot, description, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    const insEvent = db.prepare('INSERT INTO booking_events (booking_id, status, note, actor_id) VALUES (?, ?, ?, ?)');
    const sampleJobs = [
      [customerId, 'service', 1, 'Toyota', 'Corolla', 2017, 'KJT 4821', addDays(shopToday(), -9), '09:00', '', 'completed',
        [['pending', 'Booking received.'], ['confirmed', ''], ['in_progress', 'Car in bay 1.'], ['completed', 'Done. Next oil change due at 98,000 km.']]],
      [customerId, 'repair', null, 'Toyota', 'Corolla', 2017, 'KJT 4821', days[0], '10:00',
        'Grinding noise from front left wheel when braking at low speed.', 'confirmed',
        [['pending', 'Repair request received.'], ['confirmed', 'Bring the car in by 09:45 please.']]],
      [otherId, 'service', 2, 'Honda', 'Civic', 2020, 'RHN 0932', days[0], '10:00', 'Please check rear wiper too.', 'pending',
        [['pending', 'Booking received.']]],
      [otherId, 'service', 7, 'Volkswagen', 'Golf', 2015, 'LMB 7710', days[1], '08:00', '', 'in_progress',
        [['pending', 'Booking received.'], ['confirmed', ''], ['in_progress', 'Belt kit ordered; work started.']]],
    ];
    for (const [uid, kind, svc, make, model, year, plate, date, slot, desc, status, events] of samples ? sampleJobs : []) {
      const id = Number(insBooking.run(uid, kind, svc, make, model, year, plate, date, slot, desc, status).lastInsertRowid);
      for (const [s, note] of events) insEvent.run(id, s, note, s === 'pending' ? uid : 1);
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  const lines = [
    'CarCare development credentials (generated by seed; do not commit)',
    `admin@carcare.local  ${process.env.SEED_ADMIN_PASSWORD ? '(from SEED_ADMIN_PASSWORD)' : adminPass}`,
    `sam@carcare.local    ${process.env.SEED_CUSTOMER_PASSWORD ? '(from SEED_CUSTOMER_PASSWORD)' : customerPass}`,
    '',
  ];
  if (writeCredentials) writeFileSync(CREDENTIALS_FILE, lines.join('\n'));
  if (!quiet) console.log(`Seeded demo data. Sign-in details written to data/dev-credentials.txt (first booking ${bookingRef(1)}).`);
  return { adminPass, customerPass };
}

// `npm run seed` seeds an empty database; `npm run reset` deletes the database first.
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const path = process.env.CARCARE_DB || DEFAULT_DB_PATH;
  if (process.argv.includes('--reset')) {
    for (const suffix of ['', '-wal', '-shm']) if (existsSync(path + suffix)) rmSync(path + suffix);
    console.log('Database deleted.');
  }
  const db = openDb(path);
  if (!seedIfEmpty(db)) console.log('Database already has data; nothing to seed. Use `npm run reset` to start over.');
  db.close();
}
