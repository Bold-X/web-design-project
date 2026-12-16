// Data layer: opens the SQLite file and applies the schema. All SQL uses bound parameters.
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
export const DEFAULT_DB_PATH = join(here, '..', 'data', 'carcare.db');

export function openDb(path = process.env.CARCARE_DB || DEFAULT_DB_PATH) {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 3000;');
  db.exec(readFileSync(join(here, 'schema.sql'), 'utf8'));
  return db;
}

// Runs fn inside BEGIN IMMEDIATE so the capacity check and the insert cannot interleave
// with another writer.
export function transaction(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export const bookingRef = (id) => `CC-${String(1000 + id)}`;

export function parseBookingRef(ref) {
  const m = /^CC-(\d{4,9})$/i.exec(String(ref ?? '').trim());
  return m ? Number(m[1]) - 1000 : null;
}
