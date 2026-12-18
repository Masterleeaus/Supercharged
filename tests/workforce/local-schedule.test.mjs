/**
 * Tests for server/workforce/runtime/local-schedule.ts (ported from the workforce runtime donor).
 * Pure functions, no clock, no database. Run:
 *   node --test --experimental-transform-types tests/workforce/local-schedule.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { isKnownTimeZone, nextOccurrence, parseLocalSchedule } from '../../server/workforce/runtime/local-schedule.ts';

const MEL = 'Australia/Melbourne';
const iso = (ms) => (ms === null ? null : new Date(ms).toISOString());
const at = (text) => Date.parse(text);

test('daily 09:00 Melbourne stays at 09:00 local across both daylight saving changes', () => {
  const daily = { frequency: 'daily', time: '09:00' };
  // Daylight saving starts on Sunday 4 October 2026: 09:00 AEST is 23:00Z, 09:00 AEDT is 22:00Z.
  const sat = nextOccurrence(daily, at('2026-10-02T12:00:00Z'), MEL);
  assert.equal(iso(sat), '2026-10-02T23:00:00.000Z');
  const sun = nextOccurrence(daily, sat, MEL);
  assert.equal(iso(sun), '2026-10-03T22:00:00.000Z');
  assert.equal(sun - sat, 23 * 3_600_000);
  // Daylight saving ends on Sunday 5 April 2026: the day is 25 hours long.
  const satApr = nextOccurrence(daily, at('2026-04-03T12:00:00Z'), MEL);
  assert.equal(iso(satApr), '2026-04-03T22:00:00.000Z');
  const sunApr = nextOccurrence(daily, satApr, MEL);
  assert.equal(iso(sunApr), '2026-04-04T23:00:00.000Z');
  assert.equal(sunApr - satApr, 25 * 3_600_000);
});

test('the next occurrence is strictly after the given instant', () => {
  const daily = { frequency: 'daily', time: '09:00' };
  const exactly = at('2026-12-18T22:00:00Z'); // 09:00 AEDT on 19 December
  assert.equal(iso(nextOccurrence(daily, exactly, MEL)), '2026-12-19T22:00:00.000Z');
  assert.equal(iso(nextOccurrence(daily, exactly - 1, MEL)), '2026-12-18T22:00:00.000Z');
});

test('weekdays skip the weekend on the local calendar', () => {
  const weekdays = { frequency: 'weekdays', time: '08:30' };
  // Friday 18 December 2026 at 10:00 local -> Monday 21 December 08:30 local (21:30Z on the 20th).
  assert.equal(iso(nextOccurrence(weekdays, at('2026-12-17T23:00:00Z'), MEL)), '2026-12-20T21:30:00.000Z');
});

test('weekly runs only on the chosen ISO weekdays', () => {
  const weekly = { frequency: 'weekly', time: '07:00', days: [3, 1] };
  // From Tuesday 15 December local, the next chosen day is Wednesday 16 December.
  assert.equal(iso(nextOccurrence(weekly, at('2026-12-14T22:00:00Z'), MEL)), '2026-12-15T20:00:00.000Z');
  // From Wednesday after 07:00 local, the next is Monday 21 December.
  assert.equal(iso(nextOccurrence(weekly, at('2026-12-15T21:00:00Z'), MEL)), '2026-12-20T20:00:00.000Z');
});

test('monthly uses the chosen day and rolls into the next month and year', () => {
  const monthly = { frequency: 'monthly', time: '06:00', day: 28 };
  assert.equal(iso(nextOccurrence(monthly, at('2026-12-01T00:00:00Z'), 'UTC')), '2026-12-28T06:00:00.000Z');
  assert.equal(iso(nextOccurrence(monthly, at('2026-12-28T06:00:00Z'), 'UTC')), '2027-01-28T06:00:00.000Z');
});

test('hourly follows local hour boundaries, including half-hour zones', () => {
  const hourly = { frequency: 'hourly', time: '00:00' };
  // Adelaide is UTC+10:30 in December: 13:40 local -> 14:00 local = 03:30Z.
  assert.equal(iso(nextOccurrence(hourly, at('2026-12-18T03:10:00Z'), 'Australia/Adelaide')), '2026-12-18T03:30:00.000Z');
  // Late evening crosses midnight.
  assert.equal(iso(nextOccurrence(hourly, at('2026-12-18T23:59:00Z'), 'UTC')), '2026-12-19T00:00:00.000Z');
});

test('an unknown time zone or bad input schedules nothing', () => {
  const daily = { frequency: 'daily', time: '09:00' };
  for (const zone of ['Mars/Olympus', '', 'UTC+11', 42, null]) assert.equal(nextOccurrence(daily, 0, zone), null);
  assert.equal(nextOccurrence(daily, Number.NaN, MEL), null);
  assert.equal(nextOccurrence({ frequency: 'daily', time: '9am' }, 0, MEL), null);
  assert.equal(nextOccurrence({ frequency: 'monthly', time: '09:00', day: 31 }, 0, MEL), null);
  assert.equal(isKnownTimeZone(MEL), true);
  assert.equal(isKnownTimeZone('Not/AZone'), false);
});

test('parseLocalSchedule is strict and normalises weekly days', () => {
  assert.deepEqual(parseLocalSchedule({ frequency: 'weekly', time: '07:00', days: [5, 1] }), { ok: true, schedule: { frequency: 'weekly', time: '07:00', days: [1, 5] } });
  assert.deepEqual(parseLocalSchedule({ frequency: 'hourly' }), { ok: true, schedule: { frequency: 'hourly', time: '00:00' } });
  const refused = [
    null, [], {}, { frequency: 'yearly', time: '09:00' }, { frequency: 'daily' }, { frequency: 'daily', time: '24:00' },
    { frequency: 'daily', time: '09:00', days: [1] }, { frequency: 'daily', time: '09:00', day: 1 },
    { frequency: 'weekly', time: '09:00' }, { frequency: 'weekly', time: '09:00', days: [0] }, { frequency: 'weekly', time: '09:00', days: [1, 1] },
    { frequency: 'monthly', time: '09:00' }, { frequency: 'monthly', time: '09:00', day: 29 }, { frequency: 'daily', time: '09:00', timezone: 'UTC' },
  ];
  for (const input of refused) assert.equal(parseLocalSchedule(input).ok, false, JSON.stringify(input));
});
