'use strict';

const { describe, OwnError } = require('./errors');
const { toRow } = require('./events');
const { openStore, isBusy } = require('./store');
const { isFromDesk } = require('./verify');

const MAX_BODY_BYTES = 5 * 1024 * 1024; // events with a message hold its whole text
const AT_ONCE = 5;

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size <= MAX_BODY_BYTES) chunks.push(chunk);
  }
  return size > MAX_BODY_BYTES ? null : Buffer.concat(chunks).toString('utf8');
}

function reply(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

function settings(env) {
  const { DESK_ORG_ID: orgId, DESK_WEBHOOK_ID: webhookId, DESK_KEYS_URL: keysUrl } = env;
  if (!/^\d+$/.test(orgId || '') || !/^\d+$/.test(webhookId || '') || !keysUrl) throw new OwnError('DESK_ORG_ID, DESK_WEBHOOK_ID or DESK_KEYS_URL is not set');
  return { orgId, webhookId, keysUrl };
}

module.exports = async (req, res) => {
  try {
    const body = await readBody(req);
    // Desk sends a GET without a token when a webhook is created, and wants a 200. It reads and stores nothing.
    if (req.method === 'GET') return reply(res, 200, { status: 'ready' });
    if (req.method !== 'POST') return reply(res, 405, { error: 'use_post' });

    const nowMs = Date.now();
    const { orgId, webhookId, keysUrl } = settings(process.env);
    if (!await isFromDesk(req.headers['x-zdesk-jwt'], { orgId, webhookId, keysUrl, nowMs })) return reply(res, 401, { error: 'invalid_token' });
    if (body === null) return reply(res, 413, { error: 'body_too_large' });

    let events;
    try { events = JSON.parse(body); } catch { return reply(res, 400, { error: 'invalid_json' }); }
    if (!Array.isArray(events)) return reply(res, 400, { error: 'expected_a_list' });
    const rows = events.map((event) => toRow(event, { orgId, nowMs })).filter(Boolean);

    let stored = 0;
    if (rows.length) {
      const store = await openStore(req);
      for (let i = 0; i < rows.length; i += AT_ONCE) {
        stored += (await Promise.all(rows.slice(i, i + AT_ONCE).map((row) => store.save(row)))).filter(Boolean).length;
      }
    }
    // Only now: a 200 before the rows are stored could lose them.
    return reply(res, 200, { received: events.length, stored });
  } catch (err) {
    console.error('Request failed', describe(err));
    return reply(res, isBusy(err) ? 503 : 500, { error: isBusy(err) ? 'busy' : 'internal_error' });
  }
};
