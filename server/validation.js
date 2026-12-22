// Server-side input validation. Every write goes through one of these before touching the database.
// Each validator returns { value, errors } where errors maps field name -> message.
import { SLOTS, STATUSES } from './rules.js';

export const CATEGORIES = ['maintenance', 'brakes', 'engine', 'tyres', 'electrical', 'diagnostics'];

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const str = (v) => (typeof v === 'string' ? v.trim() : '');
// Strip ASCII control characters except newline and tab.
const clean = (v) => str(v).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '');

function text(errors, body, field, { min = 0, max, label, required = true }) {
  const v = clean(body[field]);
  if (body[field] !== undefined && typeof body[field] !== 'string') {
    errors[field] = `${label} must be text.`;
  } else if (required && v.length === 0) {
    errors[field] = `${label} is required.`;
  } else if (v.length > 0 && v.length < min) {
    errors[field] = `${label} must be at least ${min} characters.`;
  } else if (v.length > max) {
    errors[field] = `${label} must be at most ${max} characters.`;
  }
  return v;
}

function integer(errors, body, field, { min, max, label }) {
  const raw = body[field];
  const n = typeof raw === 'string' && raw.trim() !== '' ? Number(raw) : raw;
  if (!Number.isInteger(n)) {
    errors[field] = `${label} must be a whole number.`;
    return null;
  }
  if (n < min || n > max) {
    errors[field] = `${label} must be between ${min} and ${max}.`;
    return null;
  }
  return n;
}

export function validateRegister(body) {
  const errors = {};
  if (!isObj(body)) return { errors: { body: 'Expected a JSON object.' } };
  const name = text(errors, body, 'name', { min: 2, max: 80, label: 'Name' });
  const email = clean(body.email).toLowerCase();
  if (!/^[^\s@]{1,64}@[^\s@]{1,190}\.[a-z]{2,24}$/i.test(email)) errors.email = 'Enter a valid email address.';
  const password = typeof body.password === 'string' ? body.password : '';
  if (password.length < 8 || password.length > 128) errors.password = 'Password must be 8–128 characters.';
  else if (!/[a-z]/i.test(password) || !/\d/.test(password)) errors.password = 'Password needs at least one letter and one number.';
  return { value: { name, email, password }, errors };
}

export function validateLogin(body) {
  const errors = {};
  if (!isObj(body)) return { errors: { body: 'Expected a JSON object.' } };
  const email = clean(body.email).toLowerCase();
  const password = typeof body.password === 'string' ? body.password : '';
  if (!email) errors.email = 'Email is required.';
  if (!password) errors.password = 'Password is required.';
  return { value: { email, password }, errors };
}

export function validateService(body) {
  const errors = {};
  if (!isObj(body)) return { errors: { body: 'Expected a JSON object.' } };
  const name = text(errors, body, 'name', { min: 3, max: 80, label: 'Name' });
  const category = str(body.category);
  if (!CATEGORIES.includes(category)) errors.category = `Category must be one of: ${CATEGORIES.join(', ')}.`;
  const description = text(errors, body, 'description', { min: 10, max: 500, label: 'Description' });
  // Price arrives in currency units (e.g. 49.5) and is stored in cents to avoid float drift.
  const priceNum = typeof body.price === 'string' ? Number(body.price) : body.price;
  let price_cents = null;
  if (typeof priceNum !== 'number' || !Number.isFinite(priceNum) || priceNum < 0 || priceNum > 100000) {
    errors.price = 'Price must be a number between 0 and 100000.';
  } else if (Math.abs(priceNum * 100 - Math.round(priceNum * 100)) > 1e-6) {
    errors.price = 'Price can have at most two decimal places.';
  } else {
    price_cents = Math.round(priceNum * 100);
  }
  const duration_min = integer(errors, body, 'duration_min', { min: 15, max: 480, label: 'Duration' });
  let active = 1;
  if (body.active !== undefined) {
    if (typeof body.active !== 'boolean') errors.active = 'Active must be true or false.';
    else active = body.active ? 1 : 0;
  }
  return { value: { name, category, description, price_cents, duration_min, active }, errors };
}

// True only for a real calendar date written as YYYY-MM-DD (2026-02-31 is not one).
export function isRealDate(text) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const d = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === text;
}

export function normalisePlate(raw) {
  return clean(raw).toUpperCase().replace(/\s+/g, ' ');
}

export function validateBooking(body, now = new Date()) {
  const errors = {};
  if (!isObj(body)) return { errors: { body: 'Expected a JSON object.' } };
  const kind = str(body.kind);
  if (!['service', 'repair'].includes(kind)) errors.kind = 'Choose a scheduled service or a repair request.';

  let service_id = null;
  if (kind === 'service' || (body.service_id !== undefined && body.service_id !== null && body.service_id !== '')) {
    service_id = integer(errors, body, 'service_id', { min: 1, max: 2 ** 31, label: 'Service' });
    if (errors.service_id) errors.service_id = 'Choose a service from the menu.';
  }

  const vehicle_make = text(errors, body, 'vehicle_make', { min: 2, max: 40, label: 'Make' });
  const vehicle_model = text(errors, body, 'vehicle_model', { min: 1, max: 40, label: 'Model' });
  const vehicle_year = integer(errors, body, 'vehicle_year', { min: 1980, max: now.getUTCFullYear() + 1, label: 'Year' });
  const plate = normalisePlate(body.plate);
  if (!/^[A-Z0-9][A-Z0-9 -]{1,10}[A-Z0-9]$/.test(plate)) errors.plate = 'Plate must be 3–12 letters, digits, spaces or dashes.';

  const appointment_date = str(body.appointment_date);
  if (!isRealDate(appointment_date)) errors.appointment_date = 'Enter a valid date (YYYY-MM-DD).';
  const slot = str(body.slot);
  if (!SLOTS.includes(slot)) errors.slot = 'Choose one of the listed time slots.';

  const description = text(errors, body, 'description', {
    min: kind === 'repair' ? 15 : 0, max: 1000, label: kind === 'repair' ? 'Fault description' : 'Notes', required: kind === 'repair',
  });

  return {
    value: { kind, service_id, vehicle_make, vehicle_model, vehicle_year, plate, appointment_date, slot, description },
    errors,
  };
}

export function validateStatusChange(body) {
  const errors = {};
  if (!isObj(body)) return { errors: { body: 'Expected a JSON object.' } };
  const status = str(body.status);
  if (!STATUSES.includes(status)) errors.status = `Status must be one of: ${STATUSES.join(', ')}.`;
  const note = text(errors, body, 'note', { max: 500, label: 'Note', required: false });
  return { value: { status, note }, errors };
}

export const hasErrors = (errors) => Object.keys(errors).length > 0;
