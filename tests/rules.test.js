// Unit tests for the business rules (no HTTP, no database).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { allowedNextStatuses, canTransition, checkBookingDate, remainingCapacity, addDays, isClosedDay } from '../server/rules.js';
import { validateBooking, validateService } from '../server/validation.js';
import { FIXED_NOW, TOMORROW, SUNDAY, validBooking } from './helpers.js';

describe('status workflow (business rule 4 and 5)', () => {
  test('admin follows the workshop workflow forwards only', () => {
    assert.deepEqual(allowedNextStatuses('pending', 'admin'), ['confirmed', 'cancelled']);
    assert.deepEqual(allowedNextStatuses('confirmed', 'admin'), ['in_progress', 'cancelled']);
    assert.deepEqual(allowedNextStatuses('in_progress', 'admin'), ['awaiting_parts', 'completed']);
    assert.deepEqual(allowedNextStatuses('awaiting_parts', 'admin'), ['in_progress']);
  });
  test('completed and cancelled are final', () => {
    for (const role of ['admin', 'customer']) {
      assert.deepEqual(allowedNextStatuses('completed', role), []);
      assert.deepEqual(allowedNextStatuses('cancelled', role), []);
    }
  });
  test('a job cannot skip straight from pending to completed', () => {
    assert.equal(canTransition('pending', 'completed', 'admin'), false);
  });
  test('customers may only cancel, and only before work starts', () => {
    assert.equal(canTransition('pending', 'cancelled', 'customer'), true);
    assert.equal(canTransition('confirmed', 'cancelled', 'customer'), true);
    assert.equal(canTransition('in_progress', 'cancelled', 'customer'), false);
    assert.equal(canTransition('pending', 'confirmed', 'customer'), false);
  });
});

describe('booking window (business rule 1 and 3)', () => {
  test('tomorrow is bookable, today is not', () => {
    assert.equal(checkBookingDate(TOMORROW, FIXED_NOW, 'UTC'), null);
    assert.match(checkBookingDate('2026-12-14', FIXED_NOW, 'UTC'), /open from 2026-12-15/);
  });
  test('60 days ahead is the limit', () => {
    assert.equal(addDays('2026-12-14', 60), '2027-02-12'); // a Friday
    assert.equal(isClosedDay('2027-02-12'), false);
    assert.equal(checkBookingDate('2027-02-12', FIXED_NOW, 'UTC'), null);
    assert.match(checkBookingDate(addDays('2026-12-14', 61), FIXED_NOW, 'UTC'), /up to 60 days/);
  });
  test('Sundays are closed', () => {
    assert.match(checkBookingDate(SUNDAY, FIXED_NOW, 'UTC'), /closed on Sundays/);
  });
});

test('capacity never goes negative (business rule 2)', () => {
  assert.equal(remainingCapacity(0), 2);
  assert.equal(remainingCapacity(2), 0);
  assert.equal(remainingCapacity(5), 0);
});

describe('input validation', () => {
  test('a valid booking passes and the plate is normalised', () => {
    const { value, errors } = validateBooking(validBooking({ plate: '  kjt   4821 ' }), FIXED_NOW);
    assert.deepEqual(errors, {});
    assert.equal(value.plate, 'KJT 4821');
  });
  test('a repair request needs a 15+ character description (business rule 7)', () => {
    const { errors } = validateBooking(validBooking({ kind: 'repair', service_id: null, description: 'noise' }), FIXED_NOW);
    assert.match(errors.description, /at least 15/);
  });
  test('impossible dates, unknown slots and future model years are rejected', () => {
    const { errors } = validateBooking(validBooking({ appointment_date: '2026-02-30', slot: '12:00', vehicle_year: 2031 }), FIXED_NOW);
    assert.ok(errors.appointment_date);
    assert.ok(errors.slot);
    assert.ok(errors.vehicle_year);
  });
  test('wrong types are rejected rather than coerced', () => {
    const { errors } = validateBooking(validBooking({ vehicle_make: ['Toyota'], plate: { $ne: '' } }), FIXED_NOW);
    assert.ok(errors.vehicle_make);
    assert.ok(errors.plate);
  });
  test('service price must have at most two decimals and be in range', () => {
    const base = { name: 'Test job', category: 'engine', description: 'A test description', duration_min: 30 };
    assert.ok(validateService({ ...base, price: 10.555 }).errors.price);
    assert.ok(validateService({ ...base, price: -1 }).errors.price);
    assert.equal(validateService({ ...base, price: 19.99 }).value.price_cents, 1999);
  });
});
