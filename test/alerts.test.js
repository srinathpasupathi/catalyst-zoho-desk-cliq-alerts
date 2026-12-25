'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { setup } = require('./setup');
const { ticketEvent, threadEvent } = require('./fake-zoho');

const MIN = 60_000;
const ago = (minutes) => new Date(Date.now() - minutes * MIN).toISOString();
const levels = () => t.posts.map((row) => `${row.alert_level}#${row.attempt}:${row.outcome}`);
let t;
test.before(async () => { t = await setup(); });
test.after(() => t.stop());
test.beforeEach(() => t.reset());

test('a ticket that waits gets one card for each level, however often the job runs', async () => {
  await t.deliver([ticketEvent('101', { createdTime: ago(61) }), ticketEvent('102', { createdTime: ago(59) })]);
  for (let i = 0; i < 3; i++) assert.equal(await t.run(), 'success');
  assert.equal(t.zoho.posts.length, 1);
  const [{ path, zapikey, body }] = t.zoho.posts;
  assert.equal(path, '/api/v2/channelsbyname/support-alerts/message');
  assert.equal(zapikey, 'cliq-test-token');
  assert.equal(body.text, 'Ticket 1157: no first answer for 1 h of business time');
  assert.equal(body.card.theme, 'modern-inline');
  assert.equal(body.buttons[0].action.data.web, 'https://desk.zoho.com/support/testportal/ShowHomePage.do#Cases/dv/101');
  t.events[0].created_at = String(Date.now() - 241 * MIN);
  await t.run(); await t.run();
  assert.deepEqual(levels(), ['wait-60#1:posted', 'wait-240#1:posted']);
});

test('overlapping runs post one card', async () => {
  await t.deliver(['101', '102', '103'].map((id) => ticketEvent(id, { createdTime: ago(90) })));
  for (let round = 0; round < 5; round++) {
    t.posts.length = t.zoho.posts.length = 0;
    await Promise.all(Array.from({ length: 6 }, () => t.run()));
    assert.equal(t.zoho.posts.length, 3);
    assert.equal(t.posts.length, 3);
  }
});

test('an answer stops the alert, also when it arrives before the ticket or during the run', async () => {
  await t.deliver([threadEvent('101')]);
  await t.deliver([ticketEvent('101', { createdTime: ago(90) }), ticketEvent('102', { createdTime: ago(90) })]);
  t.fake.after = async (call) => {
    if (call.path === '/table/DeskAlertPosts/row' && call.method === 'POST') { t.fake.after = null; await t.deliver([threadEvent('102')]); }
  };
  assert.equal(await t.run(), 'success');
  assert.equal(t.zoho.posts.length, 0);
  assert.deepEqual(levels(), ['wait-60#1:not_needed']);
});

test('late events: an old state does not replace a newer one', async () => {
  const now = Date.now();
  await t.deliver([ticketEvent('101', { createdTime: ago(90), statusType: 'Closed' }, { type: 'Ticket_Update', at: now })]);
  await t.deliver([ticketEvent('101', { createdTime: ago(90) }, { at: now - 90 * MIN })]);
  await t.deliver([{ eventType: 'Ticket_Delete', eventTime: String(now), orgId: '2389290', payload: { id: '102' } }, ticketEvent('102', { createdTime: ago(90) }, { at: now - 1000 })]);
  await t.run();
  assert.equal(t.zoho.posts.length, 0);
});

test('closed, waiting, spam and deleted tickets, and other departments, raise no alert', async () => {
  const old = { createdTime: ago(90), dueDate: ago(5) };
  await t.deliver([
    ticketEvent('101', { ...old, statusType: 'Closed' }), ticketEvent('102', { ...old, statusType: 'On Hold' }), ticketEvent('103', { ...old, isSpam: true }),
    ticketEvent('104', { ...old, isTrashed: true }), ticketEvent('105', { ...old, departmentId: '9' })
  ]);
  process.env.DEPARTMENT_IDS = '31138000000006907';
  await t.run();
  assert.equal(t.zoho.posts.length, 0);
});

test('due times: one card before, one after, and only the last level after a pause', async () => {
  await t.deliver([ticketEvent('101', { dueDate: ago(-59) }), ticketEvent('102', { dueDate: ago(-61) }), ticketEvent('103', { dueDate: ago(1) }), threadEvent('101')]);
  await t.run();
  assert.deepEqual(levels(), ['due-60#1:posted', 'due-0#1:posted']);
  t.events[0].due_at = String(Date.now() - MIN);
  await t.run();
  assert.deepEqual(levels(), ['due-60#1:posted', 'due-0#1:posted', 'due-0#1:posted']);
  assert.deepEqual(t.zoho.posts.map(({ body }) => body.text), ['Ticket 1157: due in less than 1 h', 'Ticket 1157: past its due time', 'Ticket 1157: past its due time']);
});

test('tickets from before ALERTS_FROM get no first-answer alert', async () => {
  process.env.ALERTS_FROM = ago(80);
  await t.deliver([ticketEvent('101', { createdTime: ago(90) }, { type: 'Ticket_Update' })]);
  await t.run();
  assert.equal(t.zoho.posts.length, 0);
});

test('a card that Cliq does not take is tried again later, until it is posted', async () => {
  await t.deliver([ticketEvent('101', { createdTime: ago(90) })]);
  const plans = [401, 500, 'drop', 302, 204];
  for (const plan of plans) {
    t.zoho.answer = () => plan;
    assert.equal(await t.run(), plan === 204 ? 'success' : 'failure', String(plan));
    const before = t.zoho.posts.length;
    await t.run(); // too early
    assert.equal(t.zoho.posts.length, before);
    t.due();
  }
  assert.deepEqual(levels(), ['wait-60#1:refused', 'wait-60#2:unclear', 'wait-60#3:unclear', 'wait-60#4:refused', 'wait-60#5:posted']);
  assert.doesNotMatch(JSON.stringify(t.logs), /cliq-test-token|Printer/);
});

test('after a 429 of Cliq the run stops, and nothing is lost', async () => {
  await t.deliver(['101', '102', '103'].map((id) => ticketEvent(id, { createdTime: ago(90) })));
  t.zoho.answer = () => 429;
  await t.run();
  assert.equal(t.zoho.posts.length, 1);
  t.zoho.answer = null;
  t.due();
  await t.run();
  assert.equal(t.posts.filter((row) => row.outcome === 'posted').length, 3);
});

test('a run that died is taken over after its lease, not before', async () => {
  await t.deliver([ticketEvent('101', { createdTime: ago(90) })]);
  t.zoho.answer = () => 204;
  t.fake.before = (call) => (call.method === 'PATCH' ? 'busy' : null); // the card is out, but this cannot be saved
  assert.equal(await t.run(), 'failure');
  t.fake.before = null;
  await t.run();
  assert.deepEqual(levels(), ['wait-60#1:started']);
  t.posts[0].claimed_at = String(Date.now() - 17 * MIN);
  await t.run();
  assert.deepEqual(levels(), ['wait-60#1:started', 'wait-60#2:posted']);
});

test('without a claim there is no card, and the next run posts it', async () => {
  await t.deliver([ticketEvent('101', { createdTime: ago(90) })]);
  t.fake.before = (call) => (call.path === '/table/DeskAlertPosts/row' ? 'busy' : null);
  assert.equal(await t.run(), 'failure');
  assert.equal(t.zoho.posts.length, 0);
  t.fake.before = null;
  assert.equal(await t.run(), 'success');
  assert.equal(t.zoho.posts.length, 1);
});

test('a claim whose answer got lost is still ours', async () => {
  await t.deliver([ticketEvent('101', { createdTime: ago(90) })]);
  let dropped = 0;
  t.fake.after = (call) => (call.path === '/table/DeskAlertPosts/row' && call.method === 'POST' && !dropped++ ? 'drop' : null);
  await t.run();
  assert.equal(t.zoho.posts.length, 1);
  assert.deepEqual(levels(), ['wait-60#1:posted']);
});

test('a subject cannot mention people or make links, and a foreign address gets no button', async () => {
  await t.deliver([ticketEvent('101', { createdTime: ago(90), subject: '{@participants} [click](https://evil.example) *now*', webUrl: 'https://evil.example/#x' })]);
  await t.run();
  const { body } = t.zoho.posts[0];
  assert.equal(body.buttons, undefined);
  assert.doesNotMatch(JSON.stringify(body.slides), /[@*(\[]{1}@|\{@|\[click|:\/\//);
});

test('more tickets than one page, and more alerts than one run posts', async () => {
  const now = Date.now();
  for (let i = 0; i < 700; i++) t.events.push({ ROWID: String(1000 + i), ticket_id: String(5000 + i), kind: 'ticket', status_type: 'Open', event_time: String(now), created_at: String(now - (i >= 680 ? 90 : 1) * MIN), due_at: '0' });
  await t.run();
  assert.equal(t.zoho.posts.length, 15);
  await t.run();
  assert.equal(t.zoho.posts.length, 20);
});

test('old events are deleted, and a ticket whose answer was deleted raises no alert', async () => {
  const old = Date.now() - 31 * 1440 * MIN;
  await t.deliver([threadEvent('101', {}, { at: old }), ticketEvent('101', { createdTime: new Date(old).toISOString() }, { type: 'Ticket_Update' })]);
  await t.run();
  assert.equal(t.zoho.posts.length, 0);
  assert.deepEqual(t.events.map((row) => row.kind), ['ticket']);
});

test('wrong settings stop the job before it reads anything', async () => {
  for (const [name, value] of [['TIME_ZONE', 'Mars'], ['CLIQ_API_URL', 'http://example.com'], ['CLIQ_CHANNEL', '../x'], ['CLIQ_WEBHOOK_TOKEN', ''], ['ALERTS_FROM', 'today'], ['FIRST_ANSWER_MINUTES', '1h'], ['DEPARTMENT_IDS', 'x']]) {
    t.reset();
    process.env[name] = value;
    assert.equal(await t.run(), 'failure', name);
    assert.equal(t.fake.calls.length, 0, name);
  }
});
