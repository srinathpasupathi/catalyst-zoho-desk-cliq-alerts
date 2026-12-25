'use strict';

// One card in a channel of Zoho Cliq, with a webhook token:
// https://www.zoho.com/cliq/help/platform/webhook-tokens.html
// https://www.zoho.com/cliq/help/restapi/v2/messagecards/
const TIMEOUT_MS = 10_000;

// Subjects are written by customers. Without these characters they cannot mention people, make links or format text.
const plain = (text) => String(text || '').replace(/[\p{Cc}\p{Cf}]/gu, ' ').replace(/[@*_~`<>[\]{}|#\\]/g, ' ')
  .replace(/:\/\//g, ' ').replace(/\s+/g, ' ').trim();

const inWords = (minutes) => (minutes % 60 === 0 && minutes > 0 ? `${minutes / 60} h` : `${minutes} min`);

function makeCard({ state, alert, webHost }) {
  const number = plain(state.ticketNumber) || state.ticketId;
  const what = alert.kind === 'wait' ? `no first answer for ${inWords(alert.minutes)} of business time`
    : alert.minutes === 0 ? 'past its due time' : `due in less than ${inWords(alert.minutes)}`;
  const facts = [{ Subject: plain(state.subject) || 'none' }, { Priority: plain(state.priority) || 'none' }];
  const card = {
    text: `Ticket ${number}: ${what}`,
    card: { theme: 'modern-inline', title: `Ticket ${number}: ${what}`.slice(0, 200) },
    slides: [{ type: 'label', title: 'Ticket', data: facts }]
  };
  let link;
  try { link = new URL(state.webUrl); } catch { /* no link then */ }
  if (link && link.protocol === 'https:' && link.host === webHost && !link.username) {
    card.buttons = [{ label: 'Open ticket', type: '+', key: 'open_ticket', action: { type: 'open.url', data: { web: link.href } } }];
  }
  return card;
}

// Returns { outcome, status }: posted, refused (Cliq said no), busy (too many calls) or unclear (it may be in the channel).
async function post(card, { url, channel, token }) {
  let status;
  try {
    const res = await fetch(`${url}/api/v2/channelsbyname/${channel}/message?zapikey=${encodeURIComponent(token)}`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(card),
      signal: AbortSignal.timeout(TIMEOUT_MS), redirect: 'manual'
    });
    ({ status } = res);
    await res.body?.cancel();
  } catch {
    // Not logged: the error can hold the address, and with it the token.
  }
  if (status === 200 || status === 204) return { outcome: 'posted', status };
  if (status === 429) return { outcome: 'busy', status };
  if (status >= 300 && status < 500) return { outcome: 'refused', status };
  return { outcome: 'unclear', status };
}

module.exports = { makeCard, post, plain };
