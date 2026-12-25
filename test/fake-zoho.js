'use strict';

// Local stand-ins for the parts of Zoho Desk and Zoho Cliq that this repo talks to: the public keys and signed
// events of Desk, and the channel message call of Cliq. Written from their public references, not from real accounts.
const http = require('http');
const { generateKeyPairSync, sign } = require('crypto');

const ORG = '2389290';
const WEBHOOK = '1234567891011';
const pair = (kid) => {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  return { kid, privateKey, jwk: { ...publicKey.export({ format: 'jwk' }), kid, use: 'sig', alg: 'RS256' } };
};
const b64 = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');

function makeToken(key, claims = {}, header = {}) {
  const now = Math.floor(Date.now() / 1000);
  const text = `${b64({ alg: 'RS256', typ: 'JWT', kid: key.kid, ...header })}.${b64({ iss: `orgId:${ORG}`, aud: `webhookId:${WEBHOOK}`, iat: now, exp: now + 180, ...claims })}`;
  return `${text}.${sign('RSA-SHA256', Buffer.from(text), key.privateKey).toString('base64url')}`;
}

async function startZoho() {
  const zoho = { keys: [pair('key-1')], keyReads: 0, posts: [], answer: null };
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname === '/.well-known/jwks.json') {
      zoho.keyReads++;
      if (zoho.keysDown) return res.writeHead(503).end();
      return res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ keys: zoho.keys.map((key) => key.jwk) }));
    }
    const post = { method: req.method, path: url.pathname, zapikey: url.searchParams.get('zapikey'), body: JSON.parse(Buffer.concat(chunks).toString()) };
    zoho.posts.push(post);
    const plan = zoho.answer ? await zoho.answer(post) : 204;
    if (plan === 'drop') return req.socket.destroy();
    return res.writeHead(plan).end();
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  zoho.url = `http://127.0.0.1:${server.address().port}`;
  zoho.stop = () => { server.closeAllConnections(); server.close(); };
  return zoho;
}

let clock = Date.now();
const ticketEvent = (id, values = {}, { type = 'Ticket_Add', at = clock++ } = {}) => ({
  eventType: type, eventTime: String(at), orgId: ORG,
  payload: {
    id, ticketNumber: '1157', subject: 'Printer is on fire', statusType: 'Open', priority: 'High', departmentId: '31138000000006907',
    createdTime: new Date(Date.now() - 1000).toISOString(), dueDate: null, isSpam: false, isTrashed: false, isDeleted: false,
    webUrl: `https://desk.zoho.com/support/testportal/ShowHomePage.do#Cases/dv/${id}`,
    email: 'customer@example.com', description: 'PRIVATE-TEXT', contact: { firstName: 'PRIVATE-NAME', email: 'customer@example.com' }, ...values
  }
});
const threadEvent = (ticketId, values = {}, { at = clock++ } = {}) => ({
  eventType: 'Ticket_Thread_Add', eventTime: String(at), orgId: ORG,
  payload: { id: String(at), ticketId, direction: 'out', visibility: 'public', isForward: false, isDescriptionThread: false, author: { type: 'AGENT' }, summary: 'PRIVATE-TEXT', ...values }
});

module.exports = { startZoho, pair, makeToken, ticketEvent, threadEvent, ORG, WEBHOOK };
