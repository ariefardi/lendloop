# LendLoop

Borrow what you need. Lend what you don't.

A neighborhood tool-lending board. Neighbors list tools, request them for a date range, and get notifications and overdue reminders through n8n.

**Stack:** Next.js (App Router), Clerk, Convex, n8n, TypeScript.

## How it fits together

```mermaid
flowchart LR
  B[Browser] -->|Clerk sign-in token| C[(Convex)]
  C -->|signed webhook, retried| N[n8n]
  N -->|email| M[Mailpit]
  N -->|signed: get overdue loans, save results| C
  N -->|any failed run| E[Error alert workflow] --> M
```

| Path | What it holds |
| --- | --- |
| `app/`, `components/` | Pages and UI |
| `convex/schema.ts` | Tables and indexes |
| `convex/lib/auth.ts` | `requireUser`, `requireMember` and `requireAdmin`, used by every protected function |
| `convex/tools.ts`, `loans.ts`, `users.ts` | Features and their access rules |
| `convex/automation.ts` | Notification queue, retries, reminders, write-backs |
| `convex/http.ts` | The two endpoints n8n calls |
| `n8n/workflows/` | Exported workflows, without secrets |

## Local setup

You need Node 22 or later, Docker, and free Clerk and Convex accounts.

**1. App and database**

```bash
npm install
cp .env.example .env.local   # add your Clerk keys
npx convex dev --once        # sign in and create a deployment
```

The first Convex run stops because `CLERK_JWT_ISSUER_DOMAIN` is missing. Set it to the Frontend API URL from the Clerk dashboard, then run it again:

```bash
npx convex env set CLERK_JWT_ISSUER_DOMAIN https://your-app.clerk.accounts.dev
npx convex dev --once
```

**2. Clerk session token**

In the Clerk dashboard, open **Sessions**, then **Customize session token**, and save:

```json
{
  "aud": "convex",
  "name": "{{user.full_name}}",
  "email": "{{user.primary_email_address}}"
}
```

Convex accepts only tokens with this audience. The email lets n8n reach the user.

**3. Run it**

```bash
npm run dev                  # http://localhost:3000
```

Admins cannot lend or borrow, so use two accounts: one member and one admin. Sign in once with each, then find their ids in the `users` table (`npx convex data users`):

```bash
npx convex run users:setRole '{"userId":"<admin id>","role":"admin"}'
npx convex run seed:demo '{"userId":"<member id>"}'
```

**4. n8n**

```bash
./n8n/setup.sh https://your-deployment.convex.site
./n8n/tunnel.sh              # only if Convex runs in the cloud
```

`setup.sh` creates both shared secrets, starts n8n and Mailpit, loads the credentials and workflows, and gives Convex the same secrets. It is safe to run again.

A cloud deployment cannot call `localhost`. `tunnel.sh` opens a temporary Cloudflare address that exposes `/webhook/` and nothing else. Close it with `./n8n/tunnel.sh stop`. The daily reminders work without it, because n8n makes those calls.

- n8n: http://localhost:5678 (create a local owner account on first visit)
- Emails: http://localhost:8025 (Mailpit catches them all, so no real inbox is used)

To see reminders without waiting for 9:00, open **LendLoop: overdue reminders** and run it from **Run now**. The sample data includes two overdue loans.

**Checks**

```bash
npm test && npm run lint && npm run build
```

[TEST-CASES.md](TEST-CASES.md) lists what the tests cover, plus a manual checklist for the screens and n8n.

## Environment variables

| Name | Where | Purpose |
| --- | --- | --- |
| `NEXT_PUBLIC_CLERK_*`, `CLERK_SECRET_KEY` | `.env.local` | Clerk |
| `CONVEX_DEPLOYMENT`, `NEXT_PUBLIC_CONVEX_*` | `.env.local` | Written by `convex dev` |
| `CLERK_JWT_ISSUER_DOMAIN` | Convex | Whose sign-in tokens Convex trusts |
| `CONVEX_TO_N8N_SECRET` | Convex, n8n credential | Signs events sent to n8n |
| `N8N_TO_CONVEX_SECRET` | Convex, n8n credential | Signs requests sent to Convex |
| `N8N_WEBHOOK_URL` | Convex | Set by `tunnel.sh` |
| `CONVEX_SITE_URL` | n8n container | Address of the Convex endpoints. Not a secret |

`setup.sh` keeps its values in `n8n/.env`, which git ignores.

## Access rules

Every rule is checked in Convex. The UI only hides buttons that would fail.

| Action | Visitor | Member | Admin |
| --- | --- | --- | --- |
| See available tools (name and category) | Yes | Yes | Yes |
| See all tools | | Yes | Yes |
| List a tool, request a loan | | Yes | |
| Edit a listing | | Own | |
| Remove a listing | | Own | Any |
| Approve, decline, mark returned | | Own tools | |
| See loans | | Own | All |
| Mark a Trusted Lender | | | Yes |

- The caller always comes from the verified Clerk token, never from an argument.
- Admin accounts only moderate. An admin who wants to borrow uses a separate member account, and an account with listings or open loans cannot be made an admin.
- Members see no Admin tab, and the admin queries refuse them.
- Roles live in Convex. Only an internal function can change them, so no browser can.
- Someone else's loan returns "not found", which does not reveal that it exists.

## Automation

**Notifications.** A loan change and its notification row commit in one transaction, which also schedules delivery. Convex signs the event and calls n8n. If n8n is down, Convex tries five times over about 14 minutes. n8n answers 202 once it has verified the event, sends the email, and reports the result.

**Reminders.** Every day at 9:00, n8n asks Convex for overdue loans, emails each borrower, and reports each result.

**Failures.** Every message has a status in Convex: `queued`, `accepted`, `sent` or `failed`. Members see it on the loan, such as "Reminder sent 2 days ago". If n8n accepts an event but reports nothing within 30 minutes, for example because it stopped halfway, Convex marks it `failed`. A late "sent" still replaces that. A failed run also triggers the error workflow, which emails the operator. n8n keeps the failed execution.

**No duplicates**

- Convex keeps one reminder row per loan per day, and asking again returns the same event id.
- n8n remembers event ids, so a repeated webhook does not send a second email.
- Once an event is `sent`, repeated write-backs change nothing.
- Reminder emails go out one at a time, so a retry never resends the ones before it.

One gap remains. If n8n stops after a reminder email leaves but before it reports back, running the reminders again that day sends that email again. An email provider that accepts idempotency keys would close it. I chose a rare repeat over a reminder that silently never arrives.

## Security and data minimization

- **Signed both ways.** HMAC-SHA256, with a different secret for each direction. Requests older than five minutes are rejected. Requests to Convex also sign the path, so a signature for one endpoint fails on the other.
- **Secrets.** They live in Convex environment variables and n8n's encrypted credentials. Exported workflows refer to credentials by id only.
- **`$env` in workflows is on** so they can read `CONVEX_SITE_URL`. For that reason the n8n container receives no secrets as environment variables.
- **The public query returns two fields**, name and category. It does not fetch the rest and hide it in the browser.
- **Emails never reach a browser.** An event carries only the recipient's email, never the other person's. Tool descriptions, roles and user ids are not sent.
- **n8n forgets.** Successful executions are not stored. Failed ones are deleted after a week.
- **Local by default.** n8n and Mailpit listen on `127.0.0.1` only.

## Known limits

- A tool has one active loan at a time, so there are no advance bookings.
- Tools and loans are paged. The admin's member list shows the newest 200 accounts, and each reminder run handles 100 overdue loans.
- "Overdue" is decided in UTC.
- n8n compares signatures with `===`, which is not constant-time. Convex uses a constant-time check.

## For production

- **Accounts:** production Clerk and Convex instances, and a Clerk webhook that removes a user's data when they delete their account.
- **n8n:** a permanent HTTPS address instead of the tunnel, Postgres instead of SQLite, SSO, and backups of the encryption key.
- **Email:** a real provider with idempotency keys, a verified domain, and an unsubscribe option for reminders.
- **Abuse:** rate limits on listings, requests and the webhook.
- **Operations:** alerts that do not depend on the same mail server, secret rotation that accepts the old and new key for a short time, and an audit log of admin actions.
- **Scale:** a paged member list, reminders in each borrower's time zone, and date-range bookings.
- **Privacy:** a retention period for returned loans and their automation history.

## Use of AI

I built this with Claude Code, which wrote most of the code, tests and this document. The access rules and both signature checks have automated tests. The full notification and reminder flows were also run against a live n8n, including with n8n and the mail server stopped.
