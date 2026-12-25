'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { setup } = require('./setup');
const { pair, makeToken, ticketEvent, threadEvent, WEBHOOK } = require('./fake-zoho');

let t;
test.before(async () => { t = await setup(); });
test.after(() => t.stop());
test.beforeEach(() => t.reset());

test('a signed event is stored once, also when Desk sends it again or twice at the same time', async () => {
  const event = ticketEvent('101');
  assert.deepEqual(await t.deliver([event]), { status: 200, body: { received: 1, stored: 1 } });
  assert.deepEqual((await t.deliver([event])).body, { received: 1, stored: 0 });
  const other = ticketEvent('102');
  const answers = await Promise.all(Array.from({ length: 10 }, () => t.deliver([other])));
  assert.ok(answers.every(({ status }) => status === 200));
  assert.equal(t.events.length, 2);
});

test('only what an alert needs is stored and logged', async () => {
  await t.deliver([ticketEvent('101'), threadEvent('101')]);
  assert.equal(t.events.length, 2);
  assert.doesNotMatch(JSON.stringify([t.events, t.logs]), /PRIVATE|customer@/);
});

test('the check of a new webhook gets a 200 and stores nothing', async () => {
  assert.equal((await t.deliver(null, { method: 'GET', token: null })).status, 200);
  assert.equal(t.fake.calls.length, 0);
});

test('a token that is missing, changed, expired, or for another webhook or organization gets 401', async () => {
  const key = t.zoho.keys[0];
  const past = Math.floor(Date.now() / 1000) - 600;
  const [head, claims, signature] = makeToken(key).split('.');
  const forged = Buffer.from(JSON.stringify({ iss: 'orgId:2389290', aud: `webhookId:${WEBHOOK}`, exp: 99999999999 })).toString('base64url');
  const bad = [
    null, 'x', 'a.b.c', `${head}.${forged}.${signature}`, `${head}.${claims}.`, makeToken(key, { exp: past }), makeToken(key, { exp: past * 1000 }), makeToken(key, { exp: undefined }),
    makeToken(key, { aud: 'webhookId:1' }), makeToken(key, { iss: 'orgId:1' }), makeToken(key, {}, { alg: 'none' }), makeToken(key, {}, { alg: 'HS256' }),
    makeToken({ ...pair('key-1') }), makeToken(pair('key-unknown'))
  ];
  for (const token of bad) assert.equal((await t.deliver([ticketEvent('101')], { token })).status, 401, String(token));
  assert.equal(t.fake.calls.length, 0);
  assert.equal((await t.deliver([ticketEvent('101')], { token: makeToken(key, { exp: Date.now() + 60_000 }) })).status, 200); // milliseconds
});

test('events of another organization in a valid request are ignored', async () => {
  assert.deepEqual((await t.deliver([{ ...ticketEvent('101'), orgId: '1' }])).body, { received: 1, stored: 0 });
});

test('internal notes, customer messages, automatic mails and unknown events are not answers', async () => {
  const events = [
    threadEvent('101', { direction: 'in', author: { type: 'END_USER' } }), threadEvent('101', { visibility: 'private' }), threadEvent('101', { author: { type: 'SYSTEM' } }),
    threadEvent('101', { isForward: true }), threadEvent('101', { isDescriptionThread: true }), { ...ticketEvent('101'), eventType: 'Contact_Add' }, null, { ...ticketEvent("1' OR") }
  ];
  assert.deepEqual((await t.deliver(events)).body, { received: 8, stored: 0 });
});

test('bad bodies get 400, and a busy or broken Data Store never gets a 200', async () => {
  assert.equal((await t.deliver(null, { raw: '{' })).status, 400);
  assert.equal((await t.deliver(null, { raw: '{}' })).status, 400);
  t.fake.before = () => 'busy';
  assert.equal((await t.deliver([ticketEvent('101')])).status, 503);
  delete t.fake.tables.DeskAlertEvents;
  t.fake.before = null;
  assert.equal((await t.deliver([ticketEvent('101')])).status, 500);
  t.fake.tables.DeskAlertEvents = t.events;
});

test('an insert that fails while reading works is not taken for a stored event', async () => {
  t.fake.before = (call) => (call.path.endsWith('/row') ? 'busy' : null);
  assert.equal((await t.deliver([ticketEvent('101')])).status, 503);
  assert.equal(t.events.length, 0);
});

test('a stored event whose answer got lost is still a 200', async () => {
  let dropped = 0;
  t.fake.after = (call) => (call.method === 'POST' && call.path.endsWith('/row') && !dropped++ ? 'drop' : null);
  assert.equal((await t.deliver([ticketEvent('101')])).status, 200);
  assert.equal(t.events.length, 1);
});

test('missing settings give 500, not an open door', async () => {
  process.env.DESK_WEBHOOK_ID = 'replace-me';
  assert.equal((await t.deliver([ticketEvent('101')], { token: null })).status, 500);
  assert.equal(t.events.length, 0);
});
