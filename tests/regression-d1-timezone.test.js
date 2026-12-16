// Regression test for defect D1 (see the project report, section 5).
// Symptom: just after midnight in the shop's time zone, customers could book a slot for the same day,
// because "today" was computed in UTC instead of shop time.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shopToday, checkBookingDate } from '../server/rules.js';

// 21:30 UTC on 16 Dec = 01:30 on 17 Dec in Dubai (UTC+4).
const justAfterMidnightInDubai = new Date('2026-12-16T21:30:00Z');

test('D1: shopToday uses the shop time zone, not UTC', () => {
  assert.equal(shopToday(justAfterMidnightInDubai, 'Asia/Dubai'), '2026-12-17');
  assert.equal(shopToday(justAfterMidnightInDubai, 'UTC'), '2026-12-16');
});

test('D1: a same-day booking is rejected just after local midnight', () => {
  const reason = checkBookingDate('2026-12-17', justAfterMidnightInDubai, 'Asia/Dubai');
  assert.match(String(reason), /Bookings open from 2026-12-18/);
});

test('D1: the next local day is still bookable', () => {
  assert.equal(checkBookingDate('2026-12-18', justAfterMidnightInDubai, 'Asia/Dubai'), null);
});

test('D1: west of UTC, late evening still counts as the local day', () => {
  // 03:00 UTC on 17 Dec = 22:00 on 16 Dec in New York. Tomorrow (17 Dec) must be bookable.
  const lateEveningNY = new Date('2026-12-17T03:00:00Z');
  assert.equal(checkBookingDate('2026-12-17', lateEveningNY, 'America/New_York'), null);
});
