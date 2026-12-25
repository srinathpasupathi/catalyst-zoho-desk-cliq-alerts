# Setup prompt

Open this folder in Claude Code, Codex or Cursor on a machine with Node 24 and the Catalyst CLI, and paste this:

```text
Set up these Zoho Desk alerts for Zoho Cliq in my own Catalyst by Zoho project. Read README.md and AGENTS.md first.

1. Show me the section "Check first if you need this" and ask what I want to be alerted about. If the Cliq integration, SLAs or workflows of Zoho Desk are enough, tell me so and stop.
2. Check that Node is version 22 or later, that the Catalyst CLI is installed and that I am logged in. If not, tell me what to run.
3. Show me my Catalyst projects and ask which one to use. Do not pick one yourself. Run catalyst init for it and keep the existing catalyst.json.
4. Create the two tables exactly as in README.md. If you cannot create tables, give me the steps for the console and wait. Check with me that event_key and attempt_key are unique columns.
5. Ask me for my data centre, the time zone and business hours of my team, holidays, departments and the levels. Copy both catalyst-config.example.json files to catalyst-config.json in the same folders and fill these in. Set ALERTS_FROM to the current time.
6. Tell me how to create a test channel and a webhook token in Zoho Cliq. I will put the token into the file myself. Do not ask me to paste it into this chat, and do not commit these files.
7. Run npm run setup and npm test. Stop if a test fails.
8. Tell me what will be deployed and where, and ask me before you run: catalyst deploy --only functions:desk_webhook,functions:desk_alerts
9. Guide me through the webhook in Zoho Desk. Put its ID into DESK_WEBHOOK_ID and ask me before you deploy again.
10. Guide me through the job pool and the cron in the Catalyst console.
11. Help me try it with one made-up ticket in the test channel: first without an answer, then with one. Only then change to the real channel.
12. Explain when a card can come twice, and what happens when an event of Desk does not arrive.
```
