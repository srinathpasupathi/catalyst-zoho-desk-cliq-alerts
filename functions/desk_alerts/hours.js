'use strict';

// Business time in the time zone of the team, also across clock changes.
const { OwnError } = require('./errors');

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DAY_MS = 86_400_000;

function toMinutes(text) {
  const m = /^(\d{2}):(\d{2})$/.exec(text);
  const minutes = m ? Number(m[1]) * 60 + Number(m[2]) : NaN;
  if (!m || Number(m[2]) > 59 || minutes > 1440) throw new OwnError('BUSINESS_HOURS has a wrong time');
  return minutes;
}

// "Mon-Fri 09:00-12:00, Mon-Fri 13:00-17:30, Sat 10:00-14:00" gives a list of [from, to] minutes for each weekday.
function parseHours(text) {
  const week = DAYS.map(() => []);
  for (const part of String(text || '').split(',').map((p) => p.trim()).filter(Boolean)) {
    const m = /^(\w{3})(?:-(\w{3}))? (\d{2}:\d{2})-(\d{2}:\d{2})$/.exec(part);
    const first = m ? DAYS.indexOf(m[1]) : -1;
    const last = m && m[2] ? DAYS.indexOf(m[2]) : first;
    if (first < 0 || last < 0) throw new OwnError('BUSINESS_HOURS must look like "Mon-Fri 09:00-17:30, Sat 10:00-14:00"');
    const span = [toMinutes(m[3]), toMinutes(m[4])];
    if (span[0] >= span[1]) throw new OwnError('BUSINESS_HOURS must end after they start, on the same day');
    for (let day = first; ; day = (day + 1) % 7) { week[day].push(span); if (day === last) break; }
  }
  for (const spans of week) {
    spans.sort((a, b) => a[0] - b[0]);
    if (spans.some((span, i) => i && span[0] < spans[i - 1][1])) throw new OwnError('BUSINESS_HOURS has times that overlap');
  }
  if (week.every((spans) => !spans.length)) throw new OwnError('BUSINESS_HOURS is empty');
  return week;
}

function parseHolidays(text) {
  const days = String(text || '').split(',').map((p) => p.trim()).filter(Boolean);
  for (const day of days) {
    const ms = /^\d{4}-\d{2}-\d{2}$/.test(day) ? Date.parse(`${day}T00:00:00Z`) : NaN;
    if (!Number.isFinite(ms) || new Date(ms).toISOString().slice(0, 10) !== day) throw new OwnError('HOLIDAYS must be dates like 2026-12-25');
  }
  return new Set(days);
}

function makeClock({ timeZone, hours, holidays }) {
  let format;
  try {
    format = new Intl.DateTimeFormat('en-US', {
      timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit'
    });
  } catch { throw new OwnError('TIME_ZONE must be a name like Europe/Berlin'); }

  // What the clock on the wall shows, written as if it were UTC.
  const wall = (ms) => {
    const p = Object.fromEntries(format.formatToParts(ms).map(({ type, value }) => [type, Number(value)]));
    return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  };
  // The moment at which the wall shows this time. A time that a clock change skips becomes the moment of the change
  // or later. Of a time that happens twice, this is the first.
  const moment = (wallMs) => {
    const offsets = [wall(wallMs - DAY_MS) - (wallMs - DAY_MS), wall(wallMs + DAY_MS) - (wallMs + DAY_MS)];
    const found = offsets.map((offset) => wallMs - offset).filter((ms) => wall(ms) === wallMs);
    return found.length ? Math.min(...found) : wallMs - offsets[0];
  };

  // Business milliseconds between two moments. Stops counting at `enough`, so that old tickets cost little.
  function between(from, to, enough = Infinity) {
    let sum = 0;
    for (let day = Math.floor(wall(from) / DAY_MS) * DAY_MS; day <= wall(to) && sum < enough; day += DAY_MS) {
      const date = new Date(day);
      if (holidays.has(date.toISOString().slice(0, 10))) continue;
      for (const [start, end] of hours[date.getUTCDay()]) {
        const open = Math.max(moment(day + start * 60_000), from);
        const close = Math.min(moment(day + end * 60_000), to);
        if (close > open) sum += close - open;
      }
    }
    return sum;
  }
  return { between };
}

module.exports = { parseHours, parseHolidays, makeClock };
