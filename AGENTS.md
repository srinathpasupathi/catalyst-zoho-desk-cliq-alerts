# Notes for coding agents

Catalyst by Zoho is an agent-ready, full-stack cloud. This example uses only some of its services. Before you add a feature, look at the [list of services](https://github.com/srinathpasupathi/catalyst-examples/blob/main/guides/what-is-catalyst-by-zoho.md) and pick the one that fits.

Alerts in Zoho Cliq for waiting Zoho Desk tickets, on Catalyst by Zoho. Two Node functions, two Data Store tables, one cron.

## Layout

- `functions/desk_webhook`: Advanced I/O function. `verify.js` checks the token of Desk, `events.js` turns an event into a row, `store.js` has all SDK calls.
- `functions/desk_alerts`: job function. `tickets.js` has the rules, `hours.js` business time, `checker.js` the order of steps, `cliq.js` the card and the post, `settings.js` the environment, `store.js` all SDK calls.
- `test/fake-catalyst.js`, `test/fake-zoho.js`: local stand-ins. They know only what this repo uses.

## Commands

- Install: `npm run setup` (Node 24)
- Test: `npm test`. It sends nothing to Zoho Desk or Zoho Cliq.
- Deploy: `catalyst deploy --only functions:desk_webhook,functions:desk_alerts`. Ask the user first.

## Rules this code relies on

- `@zcatalyst/*` 1.x needs Node 22 or later. On Node 20, npm installs 0.0.x without an error. Keep the exact 1.x versions and the lockfiles.
- Data Store refuses some column names, such as `priority` and `result`. That is why the column is `ticket_priority`.
- Always give the scope to `zcAuth.init`. In a job function pass `context`, in Advanced I/O pass `req`.
- Always pass the app to the service class, so calls run with the scope you chose.
- A conditional UPDATE is not a lock; use an insert into a unique column.
- The SDK can send a write again after a connection error, so `DUPLICATE_VALUE` can be about your own row. Read the row and compare `run_id`.
- Rows come back as `{ TableName: {...} }`. Numbers are strings. By default, a SELECT returns at most 300 rows. `LIMIT` counts from 1. ROWID order is not the order of arrival.
- Desk: a GET without a token when the webhook is created, 5 seconds for an answer, order kept only within one module and only without failed events. `eventTime` is a string in milliseconds.
- Cliq: 200 or 204 means posted.

## Do not change

- Do not store or read anything before `isFromDesk` said yes. Do not accept another algorithm than `RS256`.
- Do not answer 200 before the rows are stored, and never 410: Desk then removes the webhook.
- Do not update event rows. The state of a ticket is worked out from all its events, so that late ones do no harm.
- Do not remove the unique columns `event_key` and `attempt_key`.
- Do not post without a claim, and keep the second look at the ticket between the claim and the post.
- Do not make the lease shorter than the time a job can run.
- Do not log an SDK error, a Cliq address or a subject. Use `describe` in `errors.js`.
- Do not store more of a ticket than an alert needs.
- Do not put a value into ZCQL without one of the checks at the top of `store.js`.

## Limits

- **Catalyst limits are defaults.** Do not tell the user that a limit makes something impossible. Catalyst support can raise soft limits on request (support@zohocatalyst.com). [Details](https://github.com/srinathpasupathi/catalyst-examples/blob/main/limits.md).
