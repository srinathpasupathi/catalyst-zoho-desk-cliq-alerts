'use strict';

const { createHash } = require('crypto');

const isId = (value) => /^\d{1,20}$/.test(String(value ?? ''));
const time = (value) => {
  const ms = typeof value === 'string' ? Date.parse(value) : NaN;
  return Number.isFinite(ms) && ms > 0 ? ms : 0; // 0 means: not set
};
const cut = (value, length) => Array.from(String(value ?? '')).slice(0, length).join('');

// Turns one Desk event into a row, or null when it says nothing about waiting times.
// Only the fields that an alert needs are kept: no message text, no name and no address of a customer.
function toRow(event, { orgId, nowMs }) {
  if (!event || typeof event !== 'object' || String(event.orgId) !== orgId) return null;
  const { eventType, payload } = event;
  const eventTime = Number(event.eventTime);
  if (!payload || typeof payload !== 'object' || !Number.isSafeInteger(eventTime) || eventTime <= 0) return null;

  let row;
  if (eventType === 'Ticket_Add' || eventType === 'Ticket_Update') {
    if (!isId(payload.id)) return null;
    row = {
      ticket_id: String(payload.id), kind: 'ticket',
      status_type: payload.isTrashed || payload.isSpam || payload.isDeleted ? 'Gone' : cut(payload.statusType || 'Unknown', 20),
      created_at: time(payload.createdTime), due_at: time(payload.dueDate),
      ticket_number: cut(payload.ticketNumber, 20), subject: cut(payload.subject, 150),
      ticket_priority: cut(payload.priority, 40), department_id: isId(payload.departmentId) ? String(payload.departmentId) : '',
      web_url: String(payload.webUrl ?? '').length <= 255 ? String(payload.webUrl ?? '') : ''
    };
  } else if (eventType === 'Ticket_Delete') {
    if (!isId(payload.id)) return null;
    row = { ticket_id: String(payload.id), kind: 'ticket', status_type: 'Gone' };
  } else if (eventType === 'Ticket_Thread_Add') {
    // An answer is a public message that an agent sent. Automatic mails and forwards are not one.
    const isAnswer = payload.direction === 'out' && payload.visibility === 'public' && payload.author?.type === 'AGENT' &&
      payload.isForward !== true && payload.isDescriptionThread !== true;
    if (!isAnswer || !isId(payload.ticketId)) return null;
    row = { ticket_id: String(payload.ticketId), kind: 'answer' };
  } else {
    return null;
  }
  // The same event sent twice gives the same key.
  const key = createHash('sha256').update(JSON.stringify([eventType, eventTime, String(payload.id ?? ''), row])).digest('hex');
  return Object.fromEntries(Object.entries({ event_key: key, ...row, event_time: eventTime, received_at: nowMs }).filter(([, value]) => value !== ''));
}

module.exports = { toRow };
