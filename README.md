# Zoho Desk alerts in Zoho Cliq on Catalyst by Zoho

Posts a card in a Zoho Cliq channel when a Zoho Desk ticket waits too long for its first answer or gets close to its due time. It runs on Catalyst by Zoho: a function receives signed Desk webhooks, and a job checks the tickets every few minutes.

I work on Catalyst at Zoho. This is my own example, not an official Zoho product.

**About Catalyst by Zoho:** it is an [agent-ready, full-stack cloud](https://catalyst.zoho.com/). One project brings front-end hosting, functions, app hosting, databases, file storage, sign-in, jobs, events and AI services. Coding agents can work with it through [agent skills](https://catalyst.zoho.com/catalyst-agent-skills.html), an [MCP server](https://docs.catalyst.zoho.com/en/ai-toolkit/catalyst-mcp-server/overview/) and a [CLI mode without prompts](https://docs.catalyst.zoho.com/en/ai-toolkit/ni-cli/motivation/).

What it does:

- Checks the signed token of each Desk webhook, and stores the event before it answers.
- Counts waiting time in your business hours and your time zone, with holidays and clock changes.
- Makes one alert for each ticket and level, also when two jobs overlap.
- Looks at the ticket again right before it posts, so a ticket that was answered meanwhile raises no alert.
- Tries again later when Cliq does not take a card.
- Copes with events that arrive twice, late or in the wrong order.

**Not tested with Zoho Desk or Zoho Cliq.** No real Desk or Cliq account was used. See [Status](#status).

## Check first if you need this

Zoho Desk can do much of this without any code:

- **Due times in Cliq:** the [Cliq integration of Zoho Desk](https://help.zoho.com/portal/en/kb/desk/integrations-and-marketplace/collaboration/articles/zoho-cliq-integration) posts ticket events to channels, one for each department if you want. Its help page lists an alert 30 minutes and one hour before a ticket is due, and one for escalations.
- **First answers:** [SLAs in Zoho Desk](https://help.zoho.com/portal/en/kb/desk/for-administrators/help-desk-automation/articles/creating-and-using-slas) have response times, business hours with holidays, and escalations before or after the time. They can send emails, assign the ticket or change its priority.
- **Your own rules:** [workflow notifications](https://help.zoho.com/portal/en/kb/desk/automation/workflows/articles/configure-workflow-notification-for-cliq-slack-ms-teams-and-chat) send a message to a Cliq channel when a rule matches.

Use these if they fit. This example is for the rest: other times than the ones offered, several levels, your own card, one place for rules that your Desk edition does not have, or a start for your own logic.

## Status

- **Zoho Desk and Zoho Cliq were stand-ins in every test.** No real Desk webhook and no real Cliq channel was used. The stand-ins are written from the public references, so the real services can behave differently.
- **Locally:** 30 automated tests on Node 24, with the real SDK packages against small fakes on localhost.
- **Live on 25 December 2026, in the Development environment:** both functions, the two tables, and a cron. A third function played Desk's public keys and the Cliq channel. Covered: token checks, copies and late events, five jobs at once in 10 rounds, Cliq answers 401, 429, 500 and a timeout, an answer during a run, and business hours across clock changes. See [RESULTS.md](RESULTS.md).
- **Not tested live:** the Production environment, a real answer of Cliq that gets lost on the network, and more than 2,400 stored events.

Start with a test channel.

## How it fits together

```
Zoho Desk --webhook--> Advanced I/O function desk_webhook --> Data Store: DeskAlertEvents
                         token, store, answer 200                  |
                                                                   |
Cron, every 5 minutes --> Job function desk_alerts ----------------+
                              |         |
                              |         +--> Data Store: DeskAlertPosts
                              +--> Zoho Cliq channel
```

| Event from Desk | What it is used for |
|---|---|
| `Ticket_Add`, `Ticket_Update` | Status, due time, subject. The newest event time counts, not the last one to arrive |
| `Ticket_Thread_Add` | The first answer: a public message that an agent sent |
| `Ticket_Delete` | No more alerts |

Events are only added, never changed. The job works out the state of a ticket from all its events, so their order does not matter.

## When there is an alert

| Level | Alert when |
|---|---|
| `wait-60`, `wait-240` | The ticket is open and has had no answer for 60 or 240 minutes of business time since it was created |
| `due-60` | The ticket is open and its due time in Desk is less than 60 minutes away |
| `due-0` | The ticket is open and past its due time |

You can choose the minutes. Tickets with the status type `On Hold` or `Closed`, spam and deleted tickets raise no alert. If the job did not run for a while, only the highest level that was reached is posted.

Internal comments, forwards and messages that Desk sends by itself do not count as an answer.

## Quickest way

Clone this repo, open it in Claude Code, Codex or Cursor, and paste the prompt from [PROMPT.md](PROMPT.md).

## Doing it yourself

You need a Catalyst project, a Zoho Desk edition with [webhooks](https://desk.zoho.com/support/WebhookDocument.do) (the reference lists Professional and higher), a Zoho Cliq channel, Node 24 and the Catalyst CLI (`npm install -g zcatalyst-cli`, then `catalyst login`).

1. In the Catalyst console, open Data Store and create two tables. The names have to match exactly.

   `DeskAlertEvents`

   | Column | Type | Settings |
   |---|---|---|
   | `event_key` | Var Char, 64 | Is Mandatory, **Is Unique** |
   | `ticket_id` | Var Char, 20 | Is Mandatory |
   | `kind` | Var Char, 10 | Is Mandatory. `ticket` or `answer` |
   | `event_time` | BigInt | Is Mandatory |
   | `status_type` | Var Char, 20 | |
   | `created_at` | BigInt | |
   | `due_at` | BigInt | |
   | `ticket_number` | Var Char, 20 | |
   | `subject` | Var Char, 150 | |
   | `ticket_priority` | Var Char, 40 | |
   | `department_id` | Var Char, 20 | |
   | `web_url` | Var Char, 255 | |
   | `received_at` | BigInt | |

   `DeskAlertPosts`

   | Column | Type | Settings |
   |---|---|---|
   | `attempt_key` | Var Char, 50 | Is Mandatory, **Is Unique** |
   | `ticket_id` | Var Char, 20 | Is Mandatory |
   | `alert_level` | Var Char, 10 | Is Mandatory |
   | `attempt` | Int | |
   | `outcome` | Var Char, 12 | Is Mandatory |
   | `run_id` | Var Char, 36 | Is Mandatory |
   | `claimed_at` | BigInt | |
   | `next_try_at` | BigInt | |
   | `posted_at` | BigInt | |

   The column is called `ticket_priority`, because Data Store refuses the name `priority`. Times are in milliseconds since 1970. Keep both unique columns: "one alert for each level" depends on them. Remove all permissions of the App User role on both tables, because only the two functions need them.

2. In Zoho Cliq, choose a channel and note its unique name. Create a [webhook token](https://www.zoho.com/cliq/help/platform/webhook-tokens.html) under Bots & Tools. It belongs to the user who creates it, so use an account that stays, and add that user to the channel.

3. Link the folder to your project. Check afterwards that the content of `catalyst.json` is unchanged. The project ID is in the [General settings](https://docs.catalyst.zoho.com/en/getting-started/set-up-a-catalyst-project/general-settings/) of your project, and the org ID is part of the [console URL](https://docs.catalyst.zoho.com/en/getting-started/catalyst-organizations/).

   ```sh
   catalyst init --org YOUR_ORG_ID -p YOUR_PROJECT_ID -ni
   ```

4. Copy the two configs. Both copies are in `.gitignore`.

   ```sh
   cp functions/desk_webhook/catalyst-config.example.json functions/desk_webhook/catalyst-config.json
   cp functions/desk_alerts/catalyst-config.example.json functions/desk_alerts/catalyst-config.json
   ```

   | Variable of `desk_webhook` | Meaning |
   |---|---|
   | `DESK_ORG_ID` | The ID of your Desk organization |
   | `DESK_WEBHOOK_ID` | The ID of the webhook, from step 6. Until then no event is stored |
   | `DESK_KEYS_URL` | The public keys of Desk. Use the host of your data centre, for example `desk.zoho.eu` |

   | Variable of `desk_alerts` | Meaning |
   |---|---|
   | `CLIQ_API_URL` | `https://cliq.zoho.com`, or the host of your data centre |
   | `CLIQ_CHANNEL` | The unique name of the channel |
   | `CLIQ_WEBHOOK_TOKEN` | The token from step 2 |
   | `DESK_WEB_HOST` | The host in the links to your tickets. Other links are left out of the card |
   | `ALERTS_FROM` | Set this to now, for example `2026-12-25T09:00:00Z`. Older tickets raise no alert for a missing first answer, because their answers are not known here |
   | `FIRST_ANSWER_MINUTES` | Business minutes, up to 5 levels, with commas. Empty for none |
   | `DUE_MINUTES` | Minutes before the due time, up to 5 levels. `0` is the due time itself. Empty for none |
   | `TIME_ZONE` | Such as `Europe/Berlin` or `Asia/Kolkata` |
   | `BUSINESS_HOURS` | Such as `Mon-Fri 09:00-12:00, Mon-Fri 13:00-17:30, Sat 10:00-14:00` |
   | `HOLIDAYS` | Dates with commas. Add new ones each year |
   | `DEPARTMENT_IDS` | `all`, or IDs with commas |

5. Install, test and deploy.

   ```sh
   npm run setup
   npm test
   catalyst deploy --only functions:desk_webhook,functions:desk_alerts
   ```

6. In Zoho Desk, [create a webhook](https://help.zoho.com/portal/en/kb/desk/automation/webhooks/articles/setting-up-webhooks-in-zoho-desk) under Setup > Developer Space > Webhooks, or with the [webhook API](https://desk.zoho.com/support/WebhookDocument.do). Use the URL of `desk_webhook` and the events for tickets added, updated and deleted, and for threads added. In the API they are called `Ticket_Add`, `Ticket_Update`, `Ticket_Delete` and `Ticket_Thread_Add`, and `direction` = `out` is enough for the last one. For updates, do not pick single fields, or include at least the status and the due date. Turn on events from supervise rules if you use such rules. When you save it, Desk sends a request without a token to see if the address answers. Then put the ID of the webhook into `DESK_WEBHOOK_ID` and deploy again. Without it, events get the answer 500.

7. In the Catalyst console, open Job Scheduling.

   - Create a [job pool](https://docs.catalyst.zoho.com/en/job-scheduling/help/implementation/create-jobpool/) of type Function. Its memory [must be higher](https://docs.catalyst.zoho.com/en/job-scheduling/help/jobpool/key-concepts/) than the memory of `desk_alerts`.
   - Create a [pre-defined cron](https://docs.catalyst.zoho.com/en/job-scheduling/help/implementation/submit-job-predefined-cron/) that runs every 5 minutes and submits a job for `desk_alerts`. Set retries to 0, because the next run comes soon anyway.

8. Set `FIRST_ANSWER_MINUTES` to `1` for a try, deploy, create a ticket in business hours and wait for the card. Then set it back.

## Can an alert be lost, or come twice?

| Case | What happens |
|---|---|
| Two jobs run at the same time | One card. Each attempt is an insert into the unique column `attempt_key`, and only one job can make it |
| Cliq refuses the card, for example because of a wrong token | Tried again after 5, 10, 20, 40 and then every 60 minutes, as long as the alert is still true. The job ends as failed, so you see it in the console |
| Cliq answers 429 | The run stops, and a later one goes on |
| No answer from Cliq, or a server error | Tried again. **The card can then be in the channel twice**, because Cliq may have taken the first one |
| The job dies after it posted, before it saved that | The same: after 16 minutes the card is posted again |
| The ticket is answered between the last look and the post | The card is posted. That gap is the time of one call |
| An event of Desk does not get here | A lost answer gives a wrong alert, and a lost new ticket gives none until its next update. The Desk reference does not say if a failed event is sent again |

A second card costs a look. A lost alert costs a customer. So this example prefers the second card.

## API

`desk_webhook` is public, because Desk cannot sign in to Catalyst. The token in the header `X-ZDesk-JWT` is the only check for events, and nothing is stored before it.

```sh
curl -i YOUR_DESK_WEBHOOK_FUNCTION_URL
```

```
HTTP/1.1 200 OK
{"status":"ready"}
```

```sh
curl -i -X POST YOUR_DESK_WEBHOOK_FUNCTION_URL -d '[]'
```

```
HTTP/1.1 401 Unauthorized
{"error":"invalid_token"}
```

The check follows the [Desk reference](https://desk.zoho.com/support/WebhookDocument.do): `RS256` with the public key named in the token, the organization in `iss`, the webhook in `aud`, and the expiry time.

## Things that can catch you out

- **The Desk token does not cover the body.** It proves that Desk made the token for your webhook, not that the events are unchanged. Someone who got hold of a token could send other events with it until it expires. Keep request headers out of your logs.
- **Desk waits 5 seconds for an answer.** The first request after a quiet time takes longer, because the function has to start and load the keys. In four tries right after a deploy it took 1.2 to 1.4 seconds with stand-in keys on Catalyst, and about 0.1 seconds after that. Look for failed events in the beginning.
- **Desk can get a 429 or 503.** Catalyst answers 429 by itself when too many requests run at once, and this function answers 503 when Data Store is busy. The events of such a request may not be stored. Sending them again does no harm. If you see this often, ask Catalyst support to raise the number of requests at once.
- **Changes by automation.** The pages of Desk do not say whether a due time that an SLA sets sends an update event. Check in `DeskAlertEvents` that `due_at` has the time you see in Desk.
- **Never answer 410 from this address.** Desk then removes the webhook.
- **Node 20 breaks this without an error.** The `@zcatalyst/*` 1.x packages need Node 22 or later. On Node 20, npm installs 0.0.x versions instead and says nothing. Use Node 24 and `npm run setup`, which uses the lockfiles.
- **Two kinds of business hours.** `BUSINESS_HOURS` is only for the first answer. The due time comes from Desk, which has its own hours and holidays. An alert for it can come at night.
- **A new due time does not start again.** Each level is posted once for each ticket, also when the due time moves.
- **Tickets that your agents create** also wait for a first answer here. Their opening message does not count as one.
- **The subject is shown in the channel and stored in the table.** Everybody in the channel can read it. Message texts, names and email addresses are not stored. Characters that Cliq could read as a mention, a link or a format are taken out of the subject.
- **Events are kept for 30 days.** Older tickets raise no first-answer alert, and no due alert if nothing changed in them for 30 days. One run reads up to 30,000 events. Both are settings in the code of this example.
- **Up to 15 cards in one run.** That is a rule of this example. The rest comes with the next runs. Cliq has [its own limits](https://www.zoho.com/cliq/help/restapi/v2/messagecards/) per user and minute.
- **The Cliq token is part of the address** that the job calls. The code never logs that address.
- **A deploy replaces the environment variables** with those in `catalyst-config.json`. Keep the files complete.

## When not to use this

- The Cliq integration, SLAs or workflows of Zoho Desk already do what you need.
- An alert must arrive within a minute. The job runs every 5 minutes.
- You need an on-call plan, or somebody has to confirm an alert.
- You need reports about response times. Zoho Desk has them.

## Limits

Limits of Catalyst itself that this repo mentions are defaults or what one test project showed, not fixed ceilings. Catalyst support can raise soft limits on request: write to support@zohocatalyst.com with your project, the limit and the number you need. See [Catalyst limits and how to raise them](https://github.com/srinathpasupathi/catalyst-examples/blob/main/limits.md).

## Related examples

- [catalyst-zoho-crm-web-leads](https://github.com/srinathpasupathi/catalyst-zoho-crm-web-leads): send website forms to Zoho CRM as leads, without losing or doubling any
- [catalyst-stripe-to-zoho-books](https://github.com/srinathpasupathi/catalyst-stripe-to-zoho-books): record Stripe payments and refunds once in Zoho Books
- [catalyst-crm-duplicate-phone-check](https://github.com/srinathpasupathi/catalyst-crm-duplicate-phone-check): find Zoho CRM records that share a phone number
- [catalyst-zoho-token-service](https://github.com/srinathpasupathi/catalyst-zoho-token-service): call Zoho APIs with a valid access token

All examples, sorted by what you want to build: [catalyst-examples](https://github.com/srinathpasupathi/catalyst-examples).

## License

[MIT](LICENSE)
