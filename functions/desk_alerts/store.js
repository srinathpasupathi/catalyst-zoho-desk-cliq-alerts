'use strict';

const { zcAuth } = require('@zcatalyst/auth');
const { Datastore } = require('@zcatalyst/datastore');
const { setTimeout: sleep } = require('timers/promises');
const { OwnError } = require('./errors');

const EVENTS = 'DeskAlertEvents';
const ALERTS = 'DeskAlertPosts';
const COLUMNS = 'ROWID, ticket_id, kind, status_type, created_at, due_at, ticket_number, subject, ticket_priority, department_id, web_url, event_time';
const PAGE = 300; // the most rows that one SELECT returns by default
const MAX_PAGES = 100;

// Everything that goes into a query passes one of these.
const checked = (pattern, what) => (value) => {
  if (!pattern.test(String(value))) throw new OwnError(`Unexpected ${what}`);
  return String(value);
};
const rowId = checked(/^\d{1,19}$/, 'ROWID');
const int = checked(/^\d{1,16}$/, 'number');
const ticketId = checked(/^\d{1,20}$/, 'ticket ID');
const levelName = checked(/^(wait|due)-\d{1,5}$/, 'level');

const toEvent = (row) => ({
  ticketId: row.ticket_id, kind: row.kind, statusType: row.status_type, createdAt: Number(row.created_at || 0), dueAt: Number(row.due_at || 0),
  ticketNumber: row.ticket_number, subject: row.subject, priority: row.ticket_priority, departmentId: row.department_id, webUrl: row.web_url,
  eventTime: Number(row.event_time)
});
const isBusy = (err) => Boolean(err) && (Number(err.statusCode) === 429 || /TOO_MANY_REQUESTS/.test(String(err.code)));

module.exports = async function open(context) {
  // Admin scope, because a job has no signed-in user.
  // Always pass the app to the service class, so calls run with the scope you chose.
  const app = await zcAuth.init(context, { scope: 'admin' });
  const db = new Datastore(app);
  async function patiently(call) {
    for (let n = 1; ; n++) {
      try { return await call(); } catch (err) {
        if (!isBusy(err) || n === 4) throw err;
        await sleep(200 * 2 ** n * (0.5 + Math.random()));
      }
    }
  }
  const select = async (table, sql) => (await patiently(() => db.executeZCQLQuery(sql))).map((row) => row[table]);

  async function pages(where) {
    const events = [];
    for (let page = 0, after = '0'; page < MAX_PAGES; page++) {
      const rows = await select(EVENTS, `SELECT ${COLUMNS} FROM ${EVENTS} WHERE ${where} AND ROWID > ${rowId(after)} ORDER BY ROWID ASC LIMIT 1, ${PAGE}`);
      events.push(...rows.map(toEvent));
      if (rows.length < PAGE) return events;
      after = rows.at(-1).ROWID;
    }
    throw new OwnError(`More than ${PAGE * MAX_PAGES} events. Raise MAX_PAGES or lower KEEP_DAYS`);
  }

  return {
    eventsSince: (time) => pages(`event_time >= ${int(time)}`),
    eventsOf: (id, since) => pages(`ticket_id = '${ticketId(id)}' AND event_time >= ${int(since)}`),

    // The attempts to post one alert, first to last.
    async attempts(id, level) {
      const rows = await select(ALERTS, `SELECT ROWID, attempt, outcome, run_id, claimed_at, next_try_at FROM ${ALERTS} ` +
        `WHERE ticket_id = '${ticketId(id)}' AND alert_level = '${levelName(level)}' ORDER BY attempt DESC LIMIT 1, ${PAGE}`);
      return rows.map((row) => ({ n: Number(row.attempt), outcome: row.outcome, claimedAt: Number(row.claimed_at), nextTryAt: Number(row.next_try_at || 0) })).reverse();
    },

    // Takes attempt n of an alert. attempt_key is unique, so only one run can insert it. Returns the row ID or null.
    // A conditional UPDATE is not a lock; use an insert into a unique column.
    async claim({ id, level, n, runId, now }) {
      const key = `${ticketId(id)}-${levelName(level)}-${int(n)}`;
      try {
        const row = await patiently(() => db.table(ALERTS).insertRow({
          attempt_key: key, ticket_id: id, alert_level: level, attempt: n, outcome: 'started', run_id: runId, claimed_at: now
        }));
        return rowId(row.ROWID);
      } catch (err) {
        const [row] = await select(ALERTS, `SELECT ROWID, run_id FROM ${ALERTS} WHERE attempt_key = '${key}'`);
        if (!row) throw err;
        // Our own row: the insert went through, its answer got lost, and the SDK sent it again.
        return row.run_id === runId ? rowId(row.ROWID) : null;
      }
    },

    // Only the run that holds the claim calls this.
    finish: (row, values) => patiently(() => db.table(ALERTS).updateRow({ ROWID: rowId(row), ...values })),

    // By default, one DELETE takes at most 300 rows. The next runs delete the rest.
    deleteEventsBefore: (time) => patiently(() => db.executeZCQLQuery(`DELETE FROM ${EVENTS} WHERE event_time < ${int(time)}`))
  };
};
