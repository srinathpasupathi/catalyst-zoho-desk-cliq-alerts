'use strict';

const http = require('http');
const { inspect } = require('util');
const { startFake } = require('./fake-catalyst');
const { startZoho, makeToken, ORG, WEBHOOK } = require('./fake-zoho');
const schema = require('./schema');
const webhook = require('../functions/desk_webhook');
const job = require('../functions/desk_alerts');

// Runs both real functions, with the real SDK, against local fakes.
async function setup() {
  const fake = await startFake(schema);
  const zoho = await startZoho();
  const settings = {
    DESK_ORG_ID: ORG, DESK_WEBHOOK_ID: WEBHOOK, DESK_KEYS_URL: `${zoho.url}/.well-known/jwks.json`,
    CLIQ_API_URL: zoho.url, CLIQ_CHANNEL: 'support-alerts', CLIQ_WEBHOOK_TOKEN: 'cliq-test-token', DESK_WEB_HOST: 'desk.zoho.com',
    ALERTS_FROM: '2020-01-01T00:00:00Z', FIRST_ANSWER_MINUTES: '60,240', DUE_MINUTES: '60,0', TIME_ZONE: 'UTC',
    BUSINESS_HOURS: 'Mon-Sun 00:00-24:00', HOLIDAYS: '', DEPARTMENT_IDS: 'all'
  };
  Object.assign(process.env, settings);
  const logs = [];
  for (const name of ['log', 'error']) console[name] = (...parts) => logs.push(parts.map((part) => (typeof part === 'string' ? part : inspect(part))).join(' '));
  const server = http.createServer((req, res) => { Object.assign(req.headers, fake.catalystHeaders); return webhook(req, res); });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${server.address().port}`;

  async function deliver(events, { token = makeToken(zoho.keys[0]), method = 'POST', raw } = {}) {
    const res = await fetch(url, { method, headers: token ? { 'X-ZDesk-JWT': token } : {}, body: method === 'GET' ? undefined : raw ?? JSON.stringify(events) });
    return { status: res.status, body: await res.json() };
  }
  async function run({ remaining = 800_000 } = {}) {
    let ended;
    await job({ getAllJobParams: () => ({}) }, {
      catalystHeaders: fake.catalystHeaders, headers: fake.catalystHeaders,
      getRemainingExecutionTimeMs: () => remaining, closeWithSuccess: () => { ended = 'success'; }, closeWithFailure: () => { ended = 'failure'; }
    });
    return ended;
  }
  return {
    fake, zoho, logs, deliver, run, events: fake.tables.DeskAlertEvents, posts: fake.tables.DeskAlertPosts,
    // Lets time pass for the alerts: everything stored so far happened this much earlier.
    due() { for (const row of fake.tables.DeskAlertPosts) row.next_try_at = '1'; },
    reset() {
      fake.tables.DeskAlertEvents.length = fake.tables.DeskAlertPosts.length = zoho.posts.length = logs.length = fake.calls.length = 0;
      fake.before = fake.after = zoho.answer = null;
      zoho.keysDown = false;
      Object.assign(process.env, settings);
    },
    stop() { fake.stop(); zoho.stop(); server.closeAllConnections(); server.close(); }
  };
}

module.exports = { setup };
