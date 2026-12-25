'use strict';

// Checks the X-ZDesk-JWT header the way Zoho Desk documents it:
// https://desk.zoho.com/support/WebhookDocument.do  ("Webhook Authentication")
// The signature covers the header and the claims of the token. It does not cover the body.
const { createPublicKey, verify } = require('crypto');
const { OwnError } = require('./errors');

const SKEW_MS = 60_000;
const KEYS_TIMEOUT_MS = 2_000; // Desk waits 5 seconds for the whole answer
const REFRESH_MS = 60_000; // unknown key IDs must not cause a download each time

const cache = { url: null, keys: new Map(), triedAt: 0 };

async function download(url) {
  const { protocol, hostname } = new URL(url);
  if (protocol !== 'https:' && hostname !== '127.0.0.1') throw new OwnError('DESK_KEYS_URL must start with https');
  const res = await fetch(url, { signal: AbortSignal.timeout(KEYS_TIMEOUT_MS), redirect: 'error' });
  if (!res.ok) throw new OwnError(`The keys of Zoho Desk could not be read, status ${res.status}`);
  const { keys } = await res.json();
  if (!Array.isArray(keys)) throw new OwnError('The keys of Zoho Desk have an unexpected shape');
  return new Map(keys.filter((key) => key && key.kty === 'RSA' && typeof key.kid === 'string')
    .map((key) => [key.kid, createPublicKey({ key, format: 'jwk' })]));
}

async function findKey(kid, url, nowMs) {
  if (cache.url !== url) Object.assign(cache, { url, keys: new Map(), triedAt: 0 });
  if (!cache.keys.has(kid) && nowMs - cache.triedAt >= REFRESH_MS) {
    const keys = await download(url); // a failure is not remembered, so the next event tries again
    Object.assign(cache, { keys, triedAt: nowMs });
  }
  return cache.keys.get(kid);
}

const decode = (part) => JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));

// The reference says milliseconds, its example shows seconds. Take both.
const toMs = (value) => (value > 1e11 ? value : value * 1000);

// Returns true or false. Throws only when the keys cannot be read.
async function isFromDesk(token, { orgId, webhookId, keysUrl, nowMs }) {
  let header; let claims;
  const parts = typeof token === 'string' && token.length < 5000 ? token.split('.') : [];
  if (parts.length !== 3) return false;
  try { [header, claims] = [decode(parts[0]), decode(parts[1])]; } catch { return false; }
  if (!header || !claims || header.alg !== 'RS256' || typeof header.kid !== 'string') return false;
  if (claims.iss !== `orgId:${orgId}` || claims.aud !== `webhookId:${webhookId}`) return false;
  if (typeof claims.exp !== 'number' || toMs(claims.exp) + SKEW_MS < nowMs) return false;

  const key = await findKey(header.kid, keysUrl, nowMs);
  return Boolean(key) && verify('RSA-SHA256', Buffer.from(`${parts[0]}.${parts[1]}`), key, Buffer.from(parts[2], 'base64url'));
}

module.exports = { isFromDesk };
