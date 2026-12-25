'use strict';

const { OwnError } = require('./errors');
const { makeClock, parseHours, parseHolidays } = require('./hours');

function minutesList(name, text, least) {
  const list = String(text || '').split(',').map((part) => part.trim()).filter(Boolean).map(Number);
  if (list.length > 5 || list.some((n) => !Number.isInteger(n) || n < least || n > 43_200)) throw new OwnError(`${name} must be up to 5 whole numbers of minutes`);
  return [...new Set(list)].sort((a, b) => a - b);
}

function readSettings(env) {
  const { CLIQ_API_URL: url = '', CLIQ_CHANNEL: channel = '', CLIQ_WEBHOOK_TOKEN: token = '' } = env;
  if (!/^(https:\/\/[^?#]+|http:\/\/127\.0\.0\.1:\d+)$/.test(url)) throw new OwnError('CLIQ_API_URL must start with https');
  if (!/^[A-Za-z0-9_-]{1,100}$/.test(channel) || channel === 'replace-me') throw new OwnError('CLIQ_CHANNEL must be the unique name of a channel');
  if (!token || token === 'replace-me') throw new OwnError('CLIQ_WEBHOOK_TOKEN is not set');

  const alertsFrom = Date.parse(env.ALERTS_FROM || '');
  if (!Number.isFinite(alertsFrom)) throw new OwnError('ALERTS_FROM must be a time like 2026-12-25T00:00:00Z');
  const firstAnswer = minutesList('FIRST_ANSWER_MINUTES', env.FIRST_ANSWER_MINUTES, 1);
  const due = minutesList('DUE_MINUTES', env.DUE_MINUTES, 0);
  if (!firstAnswer.length && !due.length) throw new OwnError('FIRST_ANSWER_MINUTES and DUE_MINUTES are both empty');

  const departments = (env.DEPARTMENT_IDS || 'all').trim();
  if (departments !== 'all' && !/^\d+(\s*,\s*\d+)*$/.test(departments)) throw new OwnError('DEPARTMENT_IDS must be "all" or a list of IDs');
  return {
    cliq: { url: url.replace(/\/+$/, ''), channel, token },
    webHost: env.DESK_WEB_HOST || 'desk.zoho.com',
    alertsFrom, firstAnswer, due,
    departments: departments === 'all' ? null : new Set(departments.split(',').map((id) => id.trim())),
    clock: makeClock({ timeZone: env.TIME_ZONE, hours: parseHours(env.BUSINESS_HOURS), holidays: parseHolidays(env.HOLIDAYS) })
  };
}

module.exports = { readSettings };
