# Keimelion API

**The backend API for [Keimelion](https://keimelion.com)** — collaborative wishlists.

![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)
![Hono](https://img.shields.io/badge/Hono-4.x-E36002?logo=hono&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16-4169E1?logo=postgresql&logoColor=white)
![Drizzle](https://img.shields.io/badge/Drizzle_ORM-latest-C5F74F?logo=drizzle&logoColor=black)

---

## Getting started

> Prerequisites: **Node.js v20+** and **Docker Desktop**

```bash
# Install dependencies
npm install

# Copy environment variables
cp .env.example .env

# Start PostgreSQL
docker compose up -d

# Run migrations
npm run db:migrate

# (Optional) Seed with fixture users
npm run db:seed

# Start the server
npm run dev
```

The API is available at **http://localhost:3000**.

### Quick check

```bash
curl http://localhost:3000/health
# { "status": "ok", "database": "ok", "version": "1.0.0", ... }
```

---

## Stack

| Layer      | Tech                                                          |
| ---------- | ------------------------------------------------------------- |
| Runtime    | Node.js                                                       |
| Framework  | [Hono](https://hono.dev) — lightweight, TypeScript-first      |
| ORM        | [Drizzle ORM](https://orm.drizzle.team) — typed SQL, no magic |
| Database   | PostgreSQL 16                                                 |
| Validation | [Zod](https://zod.dev)                                        |
| Tests      | Vitest                                                        |

---

## Project structure

npm workspace: the API is the root package, and [`packages/sdk`](./packages/sdk) holds
`@keimelion/sdk`, the API contract (schemas, enums, HTTP client) published on npm for the other apps.

```
packages/sdk/            # @keimelion/sdk
src/
├── config/              # Environment variable validation (Zod)
├── db/
│   ├── client.ts        # Drizzle connection
│   ├── entities/        # Table schemas + fixtures (one folder per entity)
│   ├── seed/            # Seed runner + dev reset script
│   └── migrations/      # Generated SQL migrations
├── features/            # Feature modules (routes, service, repository, tests)
│   ├── auth/
│   ├── health/
│   └── users/
└── shared/              # Cross-cutting infrastructure
    ├── enums/           # HTTP codes, error codes, roles
    ├── middlewares/     # Auth, logger, rate-limit, request-id
    ├── types/           # ApiError, AppVariables, ServiceResult<T>
    └── utils/           # Hash, logger, response helpers, validation
```

---

## Commands

```bash
npm run dev           # Development server (hot reload)
npm run build         # Compile TypeScript
npm run lint          # ESLint
npm run format        # Prettier
npm run sdk:watch     # Recompile packages/sdk on change, next to `npm run dev`

npm run db:generate   # Generate migrations from schema
npm run db:migrate    # Apply pending migrations
npm run db:seed       # Insert fixture data (truncates then re-inserts)
npm run db:reset      # Drop schema, re-migrate, re-seed (dev only)
npm run db:studio     # Open Drizzle Studio (GUI)

npm test              # Run Vitest tests

npm run mail:dev      # Preview every email (FR + EN, HTML + text) at http://localhost:3100, sends nothing
npm run mail:test -- <template> <locale>  # Send one email with sample data to MAIL_TEST_TO (see Emails)
```

---

## Emails

Every transactional email is built on one shared shell, `src/shared/mail/shell/`, which implements
the KEI-164 design. An email only supplies its content; the shell does the layout, styles, dark mode,
plain-text version and footer. Sending always goes through `sendMail` (`src/shared/mail/mail.sender.ts`).

### Preview while developing

```bash
npm run dev        # serves the email images at http://localhost:3000/assets/mail/*
npm run mail:dev   # http://localhost:3100: every email, FR + EN, HTML + text
```

`mail:dev` uses sample data, sends nothing, and reloads the page on every save. Without `npm run dev`
running, the preview works but shows no images.

### Send yourself a real test email

```bash
npm run mail:test -- email-verification fr
```

The command sends through the real provider, so the local `.env` needs:

- `EMAIL_API_KEY` and `EMAIL_FROM`
- `MAIL_TEST_TO`, the address that receives the email
- `LANDING_URL`, `WEB_APP_URL` and `BACKOFFICE_URL`, non-local URLs such as
  `https://keimelion.zalbani.dev`

Mail clients can't load images from `localhost`. To see images before they are deployed, point
`APP_URL` at a pushed commit for that one command:
`APP_URL=https://raw.githubusercontent.com/Keimelion/Keimelion-API/<sha>/`.

### Add a new email

1. Create `src/features/<feature>/emails/<name>.email.ts` and return `renderEmail({...})` with the
   content: locale, subject, preheader, `bannerTheme`, kicker, title, paragraphs, button, optional
   info box, closing note and footer reason, footer links. A paragraph is a string, or runs where
   `{ strong: '...' }` sets words in bold. Keep the FR and EN copy in that file. Build links with
   `src/shared/mail/mail.links.ts` (token in the URL fragment, privacy policy link).
   `src/features/auth/emails/email-verification.email.ts` is the model to follow.
2. Register it in `src/dev/mail/email-catalog.ts` with sample data, so `mail:dev` and `mail:test`
   both cover it.
3. Send it from the service with `sendMailInBackground` (`src/shared/mail/mail.background.ts`): the
   HTTP response never waits for the provider, and a failure is logged without recipient or link.

The shell modules, in order: logo, illustrated banner, handwritten kicker, title, body, button,
info box, fallback link, ribbon divider, closing note, signature, footer.

The banner themes are `reservation`, `account`, `launch`, `staff` and `invitation`
(`src/shared/mail/shell/email-shell.theme.ts`).

### Email images

The email images are PNG files in `assets/mail/`, kept apart from the user uploads. The API serves
them at `APP_URL/assets/mail/*` in every environment.

To change an image or add a banner theme:

1. Edit `src/dev/mail/render-mail-assets.ts`. Colours, sizes and file names come from
   `src/shared/mail/shell/email-shell.theme.ts`, shared with the email HTML.
2. Run `npm run mail:assets`.
3. Commit the PNG files it generates.

Emails already sent keep loading these URLs, so a redesign should add new file names instead of
overwriting the existing files.

---

## Background jobs

The API bootstraps a small in-process scheduler (`src/cron/`) that runs lightweight maintenance jobs from the main server process. Each job runs on a cron expression evaluated in **UTC**, declared as a constant in its own job file (`src/cron/jobs/`) and registered in `src/cron/index.ts`. A restart or deploy does not shift a job: it runs at its next scheduled time whatever the boot time, and logs that time at boot (`<job> scheduled`, `nextRunAt`). Every job processes whatever is due, so a run missed while the server was down is caught up by the next one. Hourly jobs are spread over the hour and daily jobs over 03:00–03:45 UTC so they do not fire together.

| Job                                | Schedule (UTC)                | Related env vars                         | Purpose                                                                                                                                                    |
| ---------------------------------- | ----------------------------- | ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Reservation digest emails          | `0 * * * *` — hourly at :00   | —                                        | Sends the "a gift was reserved" digest (at most one a day per list), within an hour of its day being over                                                  |
| Expired JWT cleanup                | `5 * * * *` — hourly at :05   | —                                        | Deletes expired access-token rows                                                                                                                          |
| Daily stats                        | `10 * * * *` — hourly at :10  | —                                        | Stores the previous UTC day's activity counters in `daily_stats` on the first run after midnight UTC; later runs find the row and skip                     |
| Expired refresh token cleanup      | `20 * * * *` — hourly at :20  | —                                        | Deletes expired refresh-token rows                                                                                                                         |
| Expired list invite cleanup        | `25 * * * *` — hourly at :25  | —                                        | Expires pending invites past their expiry, deletes declined / revoked invites 30 days after their resolution                                               |
| Expired email verify token cleanup | `35 * * * *` — hourly at :35  | —                                        | Clears expired email verification token hashes                                                                                                             |
| Hard-delete inactive users         | `40 * * * *` — hourly at :40  | `USER_HARD_DELETE_GRACE_DAYS` (30 d)     | Purges soft-deleted and 24-month-inactive users                                                                                                            |
| Trending scores                    | `55 * * * *` — hourly at :55  | —                                        | Replaces `item_trending_scores` with each catalog item's score from its reservations and list adds over the last 7 and 30 days                             |
| Affiliate URL generation           | `*/15 * * * *` — every 15 min | `AMAZON_ASSOCIATE_TAG`                   | Fills `item_sources.affiliate_url` for sources of affiliated shops whose strategy builds links; without `AMAZON_ASSOCIATE_TAG` no Amazon link is generated |
| Mark inactive users                | `0 3 * * *` — daily at 03:00  | —                                        | Moves active accounts with no activity for 12 months to the inactive status                                                                                |
| Orphan image cleanup               | `15 3 * * *` — daily at 03:15 | `IMAGE_ORPHAN_GRACE_HOURS` (24 h)        | Deletes images rows nothing references anymore, then webp files no images row references                                                                   |
| Guest reservation data purge       | `30 3 * * *` — daily at 03:30 | `GUEST_RESERVATION_RETENTION_MONTHS` (6) | Anonymizes the personal data of reservations made without an account once their retention is over (GDPR)                                                   |
| **FX rates refresh**               | `45 3 * * *` — daily at 03:45 | `FX_REFRESH_ENABLED`, `FX_PROVIDER_URL`  | Refreshes `currencies.usd_rate` from an FX provider (only when `FX_REFRESH_ENABLED=true`)                                                                  |

### FX rates refresh

The job keeps `currencies.usd_rate` + `currencies.usd_rate_as_of` current for every supported ISO 4217 code except USD (anchor row, always 1.0).

**Provider.** [ECB daily reference rates](https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml) — free, no API key, published every working day shortly after 16:00 CET. The feed is base-EUR, so each incoming rate is pivoted to base USD: `usd_rate_X = ecb_rate_X / ecb_rate_USD` (and `usd_rate_EUR = 1 / ecb_rate_USD`). Override via `FX_PROVIDER_URL` only if you need a mirror.

**Trigger.** Two mutually-exclusive modes:

- **In-process scheduler.** Set `FX_REFRESH_ENABLED=true` and the server refreshes the rates every day at 03:45 UTC, which picks up the rates the ECB published the previous afternoon. Convenient for single-instance deployments. Not recommended with more than one API replica — every replica would hit the provider.
- **External scheduler (recommended for production).** Keep `FX_REFRESH_ENABLED=false` and drive a one-shot run from your platform scheduler (host `cron`, Docker Compose profile, Kubernetes CronJob, GitHub Actions, etc.):

  ```bash
  npm run fx:refresh
  ```

  The CLI exits `0` on success and `1` on failure.

**Guarantees.**

- **Graceful failure.** On provider HTTP error, network error, unparseable payload, or a missing USD rate, the job logs an error and skips the update — previous `usd_rate` / `usd_rate_as_of` values stay in place. No partial write.
- **Transactional update.** Every per-row `UPDATE` runs inside a single `db.transaction`; the transaction only opens after the full payload has been fetched and parsed, so a mid-batch failure rolls back the whole run.
- **Idempotent.** Re-running the job within the same day overwrites each row with the same values (modulo intraday provider revisions). Safe to re-trigger from cron, from the CLI, or from a manual invocation.

**Observability.** On success the job logs `FX refresh: rates updated` with `{ updatedCount, asOf, provider }`. On failure it logs an error with the HTTP status / parsed payload hint. The shared cron wrapper additionally emits a generic completion line per tick.

### Daily stats

`daily_stats` holds one row per UTC day (new users, items, reservations, lists and list items created that day), read by `GET /v1/admin/stats`. It is a snapshot: rows deleted later (purges, cancellations) do not rewrite past days.

To compute (or re-compute) one past day by hand, e.g. after downtime over midnight:

```bash
npm run stats:compute               # yesterday (UTC)
npm run stats:compute -- 2026-12-01 # a given day that is over
```

Re-running a day overwrites its row (upsert on the date).

### Trending scores

`item_trending_scores` holds one row per catalog item with recent activity, read by `GET /v1/items` (`trendingScore` on every item, `sort=trending:desc`):

```
score = 3 × reservations (7 d) + 1 × reservations (30 d) + 2 × distinct lists added to (7 d) + 1 × distinct lists added to (30 d)
```

The 30-day window includes the last 7 days. Weights and windows are constants in `src/cron/jobs/compute-trending-scores.ts`. Each run deletes and re-inserts every row in one transaction (readers keep the previous scores until it commits); items without a row score 0. A cancelled reservation or a removed list item is deleted, so it stops counting at the next run.

To recompute right away instead of waiting for the hourly run, e.g. right after a deploy:

```bash
npm run trending:compute
```

## Inspiration lists

`GET /v1/public/inspiration-lists` returns the public lists an admin published (`isInspiration`, `PATCH /v1/admin/lists/:id`) whose owner is active. Only a list owned by a `creator` can be published, and an account that leaves the `creator` role has its lists unpublished. The Keimêlion account is a creator like the others.

One-off migration from the former `INSPIRATION_OWNER_USER_ID` (KEI-286): turn that account into a creator and publish its public lists. Idempotent; it fails if the account does not exist.

```bash
npm run inspiration:promote -- <account uuid>
# in the API container (no src/, no tsx script):
node dist/db/scripts/promote-inspiration-account.cli.js <account uuid>
```

---

## Commit convention

This project follows [Conventional Commits](https://www.conventionalcommits.org/) enforced via `commitlint` + `husky`.

```
<type>(<scope>): <message>

feat(auth): add JWT authentication
fix(health): handle db timeout correctly
chore: update dependencies
```

| Type       | Usage                               |
| ---------- | ----------------------------------- |
| `feat`     | New feature                         |
| `fix`      | Bug fix                             |
| `refactor` | Code change with no behavior change |
| `test`     | Adding or updating tests            |
| `chore`    | Maintenance, dependencies, config   |
| `docs`     | Documentation only                  |
| `perf`     | Performance improvement             |
| `ci`       | CI/CD                               |

---

## Claude Code — agent workflow

Repo-tracked Claude Code configuration lives under `.claude/`. Feature tickets flow through a **single senior Dev agent** that owns the ticket end-to-end: implementation, architecture self-review, security audit, DB migration audit, curl smoke test, PR, and Notion status updates. There is no separate Lead Dev / DevOps / Tester agent.

| File                               | Purpose                                                                                                       |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `.claude/agents/dev.md`            | The single dev agent — merged Dev + Lead Dev + DevOps + Tester responsibilities, with a self-review checklist |
| `.claude/agents/po.md`             | Product Owner — grooms Notion tickets from specs                                                              |
| `.claude/agents/doc-writer.md`     | Updates Notion spec pages after a feature is Validated                                                        |
| `.claude/skills/build-feature/`    | `/build-feature <ticket>` — delegates to the Dev end-to-end                                                   |
| `.claude/skills/refine-ticket/`    | `/refine-ticket <ticket>` — PO + Dev collaborative refinement                                                 |
| `.claude/skills/apply-pr-review/`  | `/apply-pr-review` — Dev applies (or pushes back on) PR review comments                                       |
| `.claude/skills/document-feature/` | `/document-feature` — sync Notion specs with the implementation                                               |
| `.claude/coding-standards.md`      | Single source of truth for style rules the Dev follows and enforces                                           |

### Notion access — local REST wrapper

The Dev agent does **not** use the Notion MCP server. All Notion interactions go through `scripts/notion/notion.mjs`, a zero-dependency Node ESM wrapper around the Notion REST API — cheaper per call and lighter on tool-definition context:

```bash
node scripts/notion/notion.mjs get-page <page-id>
node scripts/notion/notion.mjs set-status <page-id> "In Progress"
node scripts/notion/notion.mjs set-property <page-id> "PR URL" "https://…"
node scripts/notion/notion.mjs add-comment <page-id> "…"
```

**Setup** (one time):

1. Create an internal Notion integration at https://www.notion.so/profile/integrations
2. Share every Notion database the agent reads or writes (backlog, features spec, MVP scope, DB schema, architecture, conventions) with the integration
3. Add `NOTION_TOKEN=secret_…` to `.env` — the wrapper auto-loads it from the CWD, no `export` needed

The PO agent keeps its Notion MCP tools (used rarely, benefits from MCP's ergonomic search + create). Only the Dev is on the wrapper.
