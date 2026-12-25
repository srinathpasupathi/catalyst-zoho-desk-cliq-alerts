'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { startZoho, pair, makeToken, ORG, WEBHOOK } = require('./fake-zoho');
const { isFromDesk } = require('../functions/desk_webhook/verify');

test('new keys are fetched when needed, at most once a minute, and a failed download is tried again', async () => {
  const zoho = await startZoho();
  try {
    const at = (nowMs) => ({ orgId: ORG, webhookId: WEBHOOK, keysUrl: `${zoho.url}/.well-known/jwks.json`, nowMs });
    const now = Date.now();
    zoho.keysDown = true;
    await assert.rejects(isFromDesk(makeToken(zoho.keys[0]), at(now)));
    zoho.keysDown = false;
    assert.equal(await isFromDesk(makeToken(zoho.keys[0]), at(now)), true);
    const next = pair('key-2');
    assert.equal(await isFromDesk(makeToken(next), at(now + 1000)), false);
    assert.equal(zoho.keyReads, 2);
    zoho.keys = [next];
    assert.equal(await isFromDesk(makeToken(next), at(now + 61_000)), true);
    assert.equal(await isFromDesk(makeToken(next), at(now + 62_000)), true);
    assert.equal(zoho.keyReads, 3);
    await assert.rejects(isFromDesk(makeToken(next), { ...at(now), keysUrl: 'http://example.com/keys' }), /https/);
  } finally { zoho.stop(); }
});
