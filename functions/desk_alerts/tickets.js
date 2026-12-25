'use strict';

// Builds the state of each ticket from its events. The order in which events arrived does not matter: the ticket event
// with the highest event_time wins, and an answer counts whenever it arrives.
function foldEvents(events) {
  const tickets = new Map();
  for (const event of events) {
    const ticket = tickets.get(event.ticketId) || { id: event.ticketId, state: null, answered: false };
    if (event.kind === 'answer') ticket.answered = true;
    // With the same time, "Gone" wins, so that a deleted ticket raises no alert.
    else if (!ticket.state || event.eventTime > ticket.state.eventTime || (event.eventTime === ticket.state.eventTime && event.statusType === 'Gone')) ticket.state = event;
    tickets.set(event.ticketId, ticket);
  }
  return tickets;
}

// The alerts a ticket needs now, at most one of each kind. After a pause of the job, only the highest level that was
// reached is reported, not each one on the way.
function neededAlerts({ state, answered }, { now, settings }) {
  if (!state || state.statusType !== 'Open') return [];
  if (settings.departments && !settings.departments.has(state.departmentId)) return [];
  const alerts = [];

  // Tickets from before ALERTS_FROM may have an answer that no event told us about.
  if (!answered && state.createdAt >= settings.alertsFrom && settings.firstAnswer.length) {
    const most = settings.firstAnswer.at(-1);
    const waited = Math.floor(settings.clock.between(state.createdAt, now, most * 60_000) / 60_000);
    const minutes = settings.firstAnswer.filter((n) => waited >= n).at(-1);
    if (minutes !== undefined) alerts.push({ kind: 'wait', level: `wait-${minutes}`, minutes });
  }
  // dueDate comes from Desk, which has already applied its own business hours.
  if (state.dueAt >= settings.alertsFrom) {
    const left = (state.dueAt - now) / 60_000;
    const minutes = settings.due.find((n) => left <= n);
    if (minutes !== undefined) alerts.push({ kind: 'due', level: `due-${minutes}`, minutes });
  }
  return alerts;
}

module.exports = { foldEvents, neededAlerts };
