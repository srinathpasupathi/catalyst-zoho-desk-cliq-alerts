'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { makeClock, parseHours, parseHolidays } = require('../functions/desk_alerts/hours');

const clock = (timeZone, hours, holidays = '') => makeClock({ timeZone, hours: parseHours(hours), holidays: parseHolidays(holidays) });
const minutes = (c, from, to) => c.between(Date.parse(from), Date.parse(to)) / 60_000;

test('nights, weekends, lunch breaks and holidays do not count', () => {
  const c = clock('Europe/Berlin', 'Mon-Fri 09:00-12:00, Mon-Fri 13:00-17:30', '2026-12-25');
  assert.equal(minutes(c, '2026-12-23T16:00:00Z', '2026-12-24T08:15:00Z'), 45); // 17:00 to 17:30, then 09:00 to 09:15
  assert.equal(minutes(c, '2026-12-24T10:30:00Z', '2026-12-24T12:30:00Z'), 60);
  assert.equal(minutes(c, '2026-12-24T16:30:00Z', '2026-12-28T08:00:00Z'), 0); // holiday and weekend
  assert.equal(minutes(c, '2026-12-28T09:00:00Z', '2026-12-28T08:00:00Z'), 0);
});

test('clock changes: the hours follow the wall clock, and only real time counts', () => {
  const office = clock('Europe/Berlin', 'Mon-Sun 09:00-17:00');
  assert.equal(minutes(office, '2026-03-28T00:00:00Z', '2026-03-29T07:30:00Z'), 480 + 30); // summer time starts: 09:00 is 07:00 UTC
  assert.equal(minutes(office, '2026-10-25T00:00:00Z', '2026-10-25T08:30:00Z'), 30); // it ends: 09:00 is 08:00 UTC
  const night = clock('Europe/Berlin', 'Mon-Sun 00:00-24:00');
  assert.equal(minutes(night, '2026-03-28T23:00:00Z', '2026-03-29T22:00:00Z'), 23 * 60);
  assert.equal(minutes(night, '2026-10-24T22:00:00Z', '2026-10-25T23:00:00Z'), 25 * 60);
  const gap = clock('Europe/Berlin', 'Sun 02:30-04:00');
  assert.equal(minutes(gap, '2026-03-29T00:00:00Z', '2026-03-29T03:00:00Z'), 30); // 02:30 does not exist and becomes 03:30
  const west = clock('America/New_York', 'Mon-Fri 09:00-17:00');
  assert.equal(minutes(west, '2026-11-02T13:00:00Z', '2026-11-02T14:30:00Z'), 30);
  assert.equal(minutes(clock('Asia/Kolkata', 'Mon-Fri 09:30-18:30'), '2026-12-28T04:00:00Z', '2026-12-28T05:00:00Z'), 60);
});

test('wrong settings are refused', () => {
  for (const text of ['', 'Mo 09:00-17:00', 'Mon 17:00-09:00', 'Mon 09:00-25:00', 'Mon 09:00-12:00, Mon-Fri 11:00-13:00', 'Mon 9-17']) assert.throws(() => parseHours(text), text);
  for (const text of ['2026-13-01', '25.12.2026', '2026-02-30']) assert.throws(() => parseHolidays(text), text);
  assert.throws(() => clock('Berlin', 'Mon 09:00-17:00'), /TIME_ZONE/);
});
