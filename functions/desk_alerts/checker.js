'use strict';

const { randomUUID } = require('crypto');
const { makeCard, post } = require('./cliq');
const { describe } = require('./errors');
const { foldEvents, neededAlerts } = require('./tickets');

const KEEP_DAYS = 30;
const DAY_MS = 86_400_000;
const LEASE_MS = 16 * 60_000; // longer than the 15 minutes that a job has by default
const MAX_POSTS = 15; // in one run. Cliq documents a limit per minute and user
const RESERVE_MS = 30_000;
const STEP_MS = 5 * 60_000;

const retryAfter = (n) => Math.min(STEP_MS * 2 ** (n - 1), 60 * 60_000);

// The number of the next attempt, or null when the alert was posted, is being posted, or has to wait.
function nextAttempt(attempts, now) {
  if (attempts.some(({ outcome }) => outcome === 'posted')) return null;
  const last = attempts.at(-1);
  if (!last) return 1;
  if (last.outcome === 'started') return last.claimedAt + LEASE_MS < now ? last.n + 1 : null; // that run died
  return last.nextTryAt <= now ? last.n + 1 : null;
}

async function check({ store, settings, now, remainingMs, log }) {
  const runId = randomUUID();
  const counts = { tickets: 0, needed: 0, posted: 0, failed: 0, notNeeded: 0, stopped: false };
  // Tickets need all their events, so waiting tickets are followed a day less than events are kept.
  const since = now() - KEEP_DAYS * DAY_MS;
  const rules = { ...settings, alertsFrom: Math.max(settings.alertsFrom, since + DAY_MS) };

  const tickets = foldEvents(await store.eventsSince(since));
  counts.tickets = tickets.size;
  for (const ticket of tickets.values()) {
    for (const alert of neededAlerts(ticket, { now: now(), settings: rules })) {
      counts.needed++;
      if (counts.posted + counts.failed >= MAX_POSTS || remainingMs() < RESERVE_MS) { counts.stopped = true; return counts; }
      try {
        const n = nextAttempt(await store.attempts(ticket.id, alert.level), now());
        if (!n) continue;
        const row = await store.claim({ id: ticket.id, level: alert.level, n, runId, now: now() });
        if (!row) continue; // another run was faster

        // Look again, as late as possible: the ticket may have been answered or closed by now.
        const fresh = foldEvents(await store.eventsOf(ticket.id, since)).get(ticket.id);
        const still = fresh && neededAlerts(fresh, { now: now(), settings: rules }).some(({ level }) => level === alert.level);
        if (!still) {
          counts.notNeeded++;
          await store.finish(row, { outcome: 'not_needed', next_try_at: now() });
          continue;
        }
        const { outcome, status } = await post(makeCard({ state: fresh.state, alert, webHost: settings.webHost }), settings.cliq);
        if (outcome === 'posted') {
          counts.posted++;
          await store.finish(row, { outcome, posted_at: now() });
        } else {
          counts.failed++;
          log('Cliq did not take an alert', JSON.stringify({ ticket: ticket.id, level: alert.level, attempt: n, outcome, status }));
          await store.finish(row, { outcome, next_try_at: now() + retryAfter(n) });
          if (outcome === 'busy') { counts.stopped = true; return counts; } // more calls would only make it longer
        }
      } catch (err) {
        // One ticket must not stop the others. If a claim is left behind, it runs out and the alert is tried again.
        counts.failed++;
        log('Alert failed', ticket.id, alert.level, describe(err));
      }
    }
  }
  await store.deleteEventsBefore(since);
  return counts;
}

module.exports = { check, nextAttempt };
