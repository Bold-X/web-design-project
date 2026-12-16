-- CarCare schema (SQLite). Applied idempotently on every start.
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  name          TEXT    NOT NULL CHECK (length(name) BETWEEN 2 AND 80),
  email         TEXT    NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT    NOT NULL,
  role          TEXT    NOT NULL DEFAULT 'customer' CHECK (role IN ('customer', 'admin')),
  created_at    TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT    PRIMARY KEY,           -- sha256 of the cookie value; the raw token is never stored
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TEXT    NOT NULL
);

CREATE TABLE IF NOT EXISTS services (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  name         TEXT    NOT NULL UNIQUE COLLATE NOCASE CHECK (length(name) BETWEEN 3 AND 80),
  category     TEXT    NOT NULL CHECK (category IN ('maintenance', 'brakes', 'engine', 'tyres', 'electrical', 'diagnostics')),
  description  TEXT    NOT NULL CHECK (length(description) BETWEEN 10 AND 500),
  price_cents  INTEGER NOT NULL CHECK (price_cents BETWEEN 0 AND 10000000),
  duration_min INTEGER NOT NULL CHECK (duration_min BETWEEN 15 AND 480),
  active       INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  created_at   TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at   TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS bookings (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id          INTEGER NOT NULL REFERENCES users(id),
  kind             TEXT    NOT NULL CHECK (kind IN ('service', 'repair')),
  service_id       INTEGER REFERENCES services(id),
  vehicle_make     TEXT    NOT NULL,
  vehicle_model    TEXT    NOT NULL,
  vehicle_year     INTEGER NOT NULL,
  plate            TEXT    NOT NULL,
  appointment_date TEXT    NOT NULL,          -- YYYY-MM-DD, shop local date
  slot             TEXT    NOT NULL,          -- HH:MM, shop local time
  description      TEXT    NOT NULL DEFAULT '',
  status           TEXT    NOT NULL DEFAULT 'pending'
                   CHECK (status IN ('pending', 'confirmed', 'in_progress', 'awaiting_parts', 'completed', 'cancelled')),
  created_at       TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at       TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  CHECK (kind = 'repair' OR service_id IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS idx_bookings_slot ON bookings (appointment_date, slot, status);
CREATE INDEX IF NOT EXISTS idx_bookings_user ON bookings (user_id);

CREATE TABLE IF NOT EXISTS booking_events (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  booking_id INTEGER NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  status     TEXT    NOT NULL,
  note       TEXT    NOT NULL DEFAULT '',
  actor_id   INTEGER REFERENCES users(id),
  created_at TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_events_booking ON booking_events (booking_id);
