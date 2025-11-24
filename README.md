# Automated Ticketing System (GitLab + WhatsApp)

End-to-end service that ingests bug reports from a specific WhatsApp Group, analyzes the message + GitLab code under configured projects, and sends a triage report via email and back to WhatsApp.

## Architecture
- **Ingestion (Webhook)**: `/webhook/whatsapp` receives WhatsApp messages (Cloud API style webhook). Validates token/signature, filters for the configured group, creates a Ticket, and acks in-group.
- **Core Service (Node.js/TypeScript + Express)**: Stores tickets in Postgres (Prisma). Kicks off async analysis per ticket.
- **GitLab Integration**: Uses PAT against `https://gitlab.ti-asia.com` to pull configured projects, scan `backend/frontend/mobile` folders, fetch matching files/snippets, and build GitLab URLs.
- **AI Analysis Layer**: Extracts keywords from the report, searches code, and optionally calls an LLM (OpenAI-compatible) using structured prompts. Falls back to deterministic heuristics.
- **Notification Layer**: Formats Markdown/HTML reports, emails them via SMTP, and posts a condensed summary back to WhatsApp.
- **Observability**: Pino-based structured logging around webhooks, GitLab calls, analysis, email/WhatsApp sends.

## Folder Structure
```
src/
  config/           # Env parsing and typed config
  db/               # Prisma client
  routes/           # Express routes (WhatsApp webhook)
  services/
    ai/             # Prompt builder + LLM client
    analysisService.ts
    emailService.ts
    gitlabService.ts
    reportService.ts
    ticketService.ts
    whatsappService.ts
  types/            # Webhook + express type extensions
  utils/            # Logger
prisma/
  schema.prisma
  migrations/0001_init/migration.sql
Dockerfile
docker-compose.yml
.env.example
```

## Prerequisites
- Node.js 20+
- Docker (for local stack)
- GitLab Personal Access Token with `read_api`/`read_repository`
- WhatsApp Cloud API (or compatible gateway) webhook + send token
- SMTP credentials (or use MailHog from docker-compose for testing)

## Setup (local dev)
1. Install deps: `npm install`
2. Copy env: `cp .env.example .env` and fill values.
3. Run DB migrations: `npx prisma migrate dev`
4. Start dev server: `npm run dev` (listens on `PORT`, default 3000).
5. Open the setup dashboard at `http://localhost:3000/dashboard` to view/update GitLab, WhatsApp, AI, and SMTP settings (stored in DB and applied at runtime, env vars remain the base).
6. In Wablas dashboard, set the webhook URL to `http://<your-host>/webhook/whatsapp`. If you want to restrict to one group, set `WABLAS_EXPECTED_GROUP_ID`; otherwise leave empty to accept group and personal chats.
7. Set notification lists if desired: `NOTIFY_EMAILS` for extra email recipients; `WABLAS_NOTIFY_LIST` for extra WA groups/numbers to receive analysis summaries.

## Docker Compose
```
docker-compose up --build
```
- Services: `app` (Node), `db` (Postgres), `mailhog` (test SMTP UI at http://localhost:8025).
- App command runs `npx prisma migrate deploy` before starting.

## Configuration Guide
- `GITLAB_BASE_URL`: `https://gitlab.ti-asia.com`
- `GITLAB_PROJECTS`: Comma/newline list of project paths (e.g., `group/api`, `group/frontend/app`)
- `GITLAB_TOKEN`: PAT with repository read access
- Wablas (WhatsApp): `WABLAS_BASE_URL`, `WABLAS_TOKEN`, optional `WABLAS_DEVICE_ID`, `WABLAS_EXPECTED_GROUP_ID` (group JID from Wablas webhook)
- Notification lists (optional): `NOTIFY_EMAILS` (comma list overrides email recipients), `WABLAS_NOTIFY_LIST` (comma list of additional WA group IDs/numbers to receive summaries)
- `SMTP_*`: SMTP host/port/user/pass/from; `SMTP_TO` comma list of recipients
- `AI_API_KEY`: Optional OpenAI-compatible key to enrich analysis
- Dashboard overrides: settings saved via `/dashboard` persist in DB and override env at runtime (env is still needed for initial boot).

## Example WhatsApp Webhook Payload (Wablas-style, group message)
```json
{
  "data": {
    "id": "wamid.ABCD",
    "group_id": "1203630xxxxxx-123456@g.us",
    "message": "Login page returns 500 when hitting /api/auth/login after deploy",
    "pushName": "Reporter"
  }
}
```

## Sample Analysis Report (Markdown)
```
# Ticket #42
**Reported:** 2024-01-12 10:30 WIB
**Source:** WhatsApp Group YOUR_GROUP_ID

## Original Message
Login page returns 500 when hitting /api/auth/login after deploy

## Summary
Likely relates to backend/auth/controller.ts based on the reported message.

## Suspected Files
- **my-api** — backend/auth/controller.ts (Lines 80-92) [View in GitLab](https://gitlab.ti-asia.com/group/my-api/-/blob/main/backend/auth/controller.ts#L80-92)

```
// surrounding snippet
const login = async (req, res) => {
  const user = await authService.login(req.body);
  ...
}
```

## Root Cause
The report mentions keywords that appear in backend/auth/controller.ts. The surrounding code is likely handling the failing path.

## Suggested Fix
Review backend/auth/controller.ts for recent changes. Add logging around the failing path and validate inputs or API responses. Consider writing a regression test to cover the scenario.
```

## End-to-End Flow
1. User posts bug text in the designated WhatsApp Group.
2. `/webhook/whatsapp` verifies source, stores a Ticket (`status=NEW`), and acks in WhatsApp.
3. Background analysis kicks off: keywords extracted → GitLab projects scanned (`backend/frontend/mobile`) → candidate snippets pulled → LLM (optional) crafts root-cause + fix.
4. Report saved to DB, emailed to recipients, and summary posted back to WhatsApp.

## Notes
- Tokens are never logged. Logs keep payloads minimal.
- Adjust code scanning paths or limits via `config.ai.maxCodeSnippets` and `preferredDirs` in `gitlabService`.
- For production, run with HTTPS termination and set strong webhook secrets.
