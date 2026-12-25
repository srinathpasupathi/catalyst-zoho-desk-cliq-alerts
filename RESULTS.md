# Test results

Measured on 25 December 2026 in the Development environment of a Catalyst project, Node v24.22.3. All data was made up.

**Zoho Desk and Zoho Cliq were stand-ins.** The events were signed with a test key. Another function gave out the public key and took the cards. No real Desk or Cliq account was used.

## Local

```sh
npm run setup
npm test
```

30 tests passed, 0 failed. Four rules were broken on purpose, and tests failed each time: the signature check, the second look at the ticket, the owner check of a claim, and a reserved column name.

## Webhook

```sh
curl -i -X POST YOUR_DESK_WEBHOOK_FUNCTION_URL -d '[]'
```

```
401 {"error":"invalid_token"}
```

| Request | Answer |
|---|---|
| Valid token | 200 `{"received":1,"stored":1}` |
| Valid token, `exp` in milliseconds | 200 |
| No token, three wrong parts, another private key, unknown key ID | 401 |
| Expired by 2 minutes, another organization, another webhook, `HS256`, `none` | 401 |
| Keys could not be read | 500, nothing stored |
| GET without a token, as Desk sends it | 200 `{"status":"ready"}` |
| PUT, broken JSON, an object, an empty list | 405, 400, 400, 200 |
| Bodies of 1 MB, just below 5 MB, and exactly 5 MB | 200 |
| Bodies above 5 MB, and 8 MB | 413 |

First request after a deploy, with the start of both functions and the download of the key: 1.21, 1.21, 1.34 and 1.41 seconds. The next request: 0.09 seconds.

## Copies and load

| Case | Result |
|---|---|
| One event, 20 copies at once, 5 rounds | One row each time. Some copies got 429 from Catalyst before the function ran |
| One event five times in one request | One row |
| 10 requests at once with 60 events each | 600 rows |
| 20 requests at once with 40 events each, 3 rounds | 33 requests stored, 6 got 503 `{"error":"busy"}` with a part of their events stored, 21 got 429 from Catalyst |
| The same requests sent again | The missing events were stored. 2,400 of 2,400 rows, no copies |

Other tests were running in the same project, so the numbers of 429 and 503 answers say little about your project.

## Alerts

| Case | Result |
|---|---|
| Waiting 90 minutes, waiting 300 minutes, past the due time | The cards `wait-60`, `wait-240` and `due-0` |
| Waiting 59 minutes, on hold, closed, spam, already answered | No card |
| A deleted and a closed ticket whose older events arrived later | No card |
| Event without subject, priority, number and link | A card with `none` and the ticket ID, without a button |
| A link with `#` in it | Unchanged in the card |
| Subject `{@participants} [x](https://evil.example) *b*` | `participants x (https evil.example) b` |
| Two more runs | No new card for a posted alert |

| Cliq stand-in | Outcome | Later |
|---|---|---|
| 204 | `posted` | |
| 401 | `refused`, next try after 5 minutes | Posted |
| 500 | `unclear`, next try after 5 minutes | Posted |
| Took the card and answered after 14 seconds | `unclear` after the 10 second limit | Posted again, so the card was there twice, as described in the README |
| 429 | `busy`, the run stopped | All three tickets posted in later runs |

The waiting times were skipped by changing `next_try_at`. With attempts 9 and 10 in the table, the next one was 11.

| Case | Result |
|---|---|
| 5 jobs at once, 5 tickets with 2 alerts each, 10 rounds | 10 cards and 10 claims in every round. Four runs shared the work each time |
| Three tickets answered, closed and deleted while the run posted its first card, 2 rounds | One card, three times `not_needed` |
| A claim left behind 17 minutes ago, and one made just now | The first was claimed again as attempt 2, the second was left alone |
| 341 events older than 30 days | Deleted in two runs, 300 and 41 |
| 340 events, 20 alerts | 15 cards in the first run, 5 in the second |
| A cron, every minute | Posted one card, and the next runs posted nothing |

## Business hours

Measured inside a function, with the time zone data 2026e. All 10 results matched the hours worked out by hand.

| Span | Business hours | Result |
|---|---|---|
| Berlin, Friday 16:30 to Monday 10:00, over the change in March and in October | Mon-Fri 09:00-17:30 | 2 h, 2 h |
| Berlin, the Sunday of the change in March and in October | All day | 23 h, 25 h |
| Berlin, the same nights | Sun 01:00-04:00 | 2 h, 4 h |
| Berlin, 24 December 16:30 to 28 December 10:00, two holidays | Mon-Fri 09:00-17:30 | 2 h |
| Kolkata, Friday 16:30 to Monday 10:00, on both weekends | Mon-Fri 09:00-17:30 | 2 h, 2 h |
| Kolkata, a whole day | All day | 24 h |

## Logs

The last 100 log lines of the webhook and of the job held no token, no Cliq address and no subject. A failed post looks like this:

```
Cliq did not take an alert {"ticket":"9101","level":"wait-60","attempt":1,"outcome":"refused","status":401}
```

## Not tested live

- Zoho Desk and Zoho Cliq themselves.
- An answer of Cliq that gets lost on the network, and a job that is stopped halfway. Local tests cover both.
- The Production environment and other data centres.
