# Keimelion API — Claude context

## Project

REST API for Keimelion, a collaborative wishlist app. Built with Hono on Node.js, PostgreSQL via Drizzle ORM.

## Stack

- **Runtime**: Node.js (ESM, `"type": "module"`)
- **Framework**: Hono
- **ORM**: Drizzle ORM + `postgres` driver
- **Validation**: Zod (env vars via `src/config/env.ts`, route inputs via `@hono/zod-validator`)
- **Tests**: Vitest
- **Linting**: ESLint with `typescript-eslint` strict + stylistic type-checked
- **Formatting**: Prettier

## Coding standards

See `.claude/coding-standards.md` for the full coding standards (early return, no `else`, naming, strict types, etc.).

## Key conventions

### TypeScript

- `moduleResolution: NodeNext` — always use `.js` extensions in imports (e.g. `./foo.js` resolves to `./foo.ts`)
- Strict mode enabled: `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, etc.
- Prefer `interface` over `type` (`@typescript-eslint/consistent-type-definitions`)
- Use `import type` for type-only imports (`@typescript-eslint/consistent-type-imports`)

### Project structure

- npm workspace: the API is the root package, `@keimelion/sdk` lives in `packages/sdk` (published on npm for the web app, the back-office and the extension)
- Code is organized by feature: `src/features/<feature>/`
- Each endpoint lives in its own file under `src/features/<feature>/endpoints/`. **Contract schemas live in `@keimelion/sdk`**: endpoint files import their request schema from `@keimelion/sdk/schemas` and services use the SDK `XParsed` types. Only API-internal, non-contract validation (path params, multipart transport coercion) may stay local in the endpoint file
- Types used only within one endpoint are defined inline; types shared across multiple files within a feature go in the mapper or service file, not in a standalone `types.ts`
- Features that cover multiple resources are subdivided: `src/features/admin/users/`, `src/features/admin/ban/`… with a top-level `admin.routes.ts` that composes the sub-routers
- Shared infrastructure (types, utils, middlewares, schemas) lives in `src/shared/`
- Shared contract primitives (pagination, password, username, slug, url, currency, sort) and contract enums come from `@keimelion/sdk`; `src/shared/schemas/` and `src/shared/enums/` only keep API-internal ones (`uuidParamSchema`, `HonoContextKey`, `NodeEnvs`)
- Generic DB queries reused across multiple features go in `src/db/entities/<entity>/` (e.g. `src/db/entities/users/users.repository.ts`); feature-specific queries stay in the feature repository
- Repository functions accept generic shared types (e.g. `PaginationQueryParsed` from the SDK), not feature-specific input types
- Tests are colocated with their feature: `src/features/<feature>/<feature>.test.ts`

### Testing

- Framework: Vitest
- Global mocks for `db/client.js` and `config/env.js` are centralized in `src/test/setup.ts` (loaded via `vitest.config.ts` `setupFiles`) — do not repeat them in individual test files
- `@typescript-eslint/unbound-method` is disabled for `*.test.ts` files (false positive with `vi.mocked`)
- Cast `res.json()` responses with `as MyType` — `Response.json()` does not accept a generic

### Error handling

- Specific error messages belong in `errorMap` under a dedicated `ErrorCode` entry (see `src/shared/utils/response.ts`), not inline via `serviceError(code, { message })`. The inline form keeps the generic message at the response top-level `message` and buries the custom one under `metadata.message` — leaky, and forces every caller to repeat the string. A dedicated code puts the specific message at `message` and lets clients branch on the specific `code`.
- `ErrorCode` and the refine / error message constants live in `@keimelion/sdk` (`@keimelion/sdk/enums`, `@keimelion/sdk/schemas`); `errorMap` (code → HTTP status + message) stays in the API (`src/shared/utils/response.ts`) and imports them. A new error code or message is added to the SDK (`packages/sdk`) in the same PR.

### API contract — `@keimelion/sdk`

- `@keimelion/sdk` is the **single source of truth for the API contract** (request/response schemas, enums, `ErrorCode`, messages). Rules and workflow: `.claude/coding-standards.md` → "API contract — `@keimelion/sdk`"
- **Any API change to a request/response shape changes `packages/sdk` in the same PR.** There is no SDK version to bump in the API: both share the version of the root `package.json`
- Changing an SDK enum requires a paired DB migration in the API (the `pgEnum`s derive from the SDK value arrays)
- Mappers are typed on SDK output types; auth tests assert each happy-path body with `schema.parse(...)`
- The API reads the **compiled** SDK (`packages/sdk/dist`): `npm install`, `dev`, `build`, `lint`, `typecheck` and `test` compile it first. While editing the SDK next to `npm run dev`, also run `npm run sdk:watch`

### External sign-in (OAuth)

`POST /v1/auth/oauth/:provider` runs the same flow for every provider (`src/features/auth/external/`). Only `providers/<provider>.ts` knows the service: it trades the code for an `ExternalIdentity`. The account, username, picture and session are shared code, and the external accounts of a user live in `external_accounts`, never in a column of `users`. An account is only created when the request says that the visitor accepted the terms (`acceptsTerms`): without it, an unknown one is a 404 `OAUTH_ACCOUNT_NOT_FOUND` whose metadata holds the email and a `signUpToken` signed for ten minutes. The web app never sends it: it asks first, then `POST /v1/auth/oauth/:provider/sign-up` trades the token for the account, without a second trip to the provider. That token only creates: on an email or external account already used, it opens nothing.

An account that already uses the email is linked automatically only when the provider runs that mailbox (`isEmailAuthoritative`, false by default; the Gmail and Workspace rule stays in `providers/google.ts`); otherwise the answer is a 409 `OAUTH_EMAIL_TAKEN` and the owner links the provider from their profile. If the account already has another account of that provider, the visitor signs in and the linked one stays. When the email of that account was never verified, whoever signed up may not own it: the password, sessions, email links and external accounts of the account are removed in the same transaction (`external-email-link.ts`).

From the profile (`users.sign-in-methods.service.ts`), linking needs a session only, unlinking needs the current password, and an account without one sets it first (`set-password`), so unlinking never removes the last way in. These routes and every session answer a `CurrentUserDetail` (`hasPassword`, `linkedProviders`); `UserDetail` also describes other people and never carries them. `authProvider` only says how the account was created.

To add a provider:

1. Add it to `EXTERNAL_PROVIDER_VALUES` in the SDK and run `npm run db:generate`. The typecheck of the API, then of the web app, fails until each has its part.
2. In the API, write `providers/<provider>.ts`, register it in `IDENTITY_FETCHERS`, add its name to `EXTERNAL_PROVIDER_NAMES` (emails), and add its credentials to `env.ts` and `.env.example`: without them the route answers 404. `isEmailVerified` is true only if the provider vouches for the email, because the account starts verified. A provider that returns no email answers `email: null`: it can be linked from a profile, but it creates no account (403 `OAUTH_EMAIL_NOT_VERIFIED`).
3. In the web app, follow "External sign-in" in its `CLAUDE.md`.
4. Set the credentials last, once the web app, the BackOffice and the extension run an SDK that knows the provider: an older SDK rejects the `authProvider` of its accounts.

## Data model rules

### RGPD exportability

Every new DB table linked to `users` — directly (FK `user_id`) **or transitively** (e.g. `list_items` → `lists` → `users`) — must be wired into the RGPD export endpoint `GET /users/me/export` in the **same ticket** that introduces the table. This is a legal obligation (RGPD art. 20 — right to portability), not an optional follow-up.

The ticket that adds such a table must:

1. Include in its AC the addition of the new section in the export (JSON + CSV)
2. Add corresponding tests in `src/features/users/users.test.ts`
3. Confirm no sensitive field (internal tokens, secrets, hashes) leaks in the export mapper

**Exception — anonymous analytics tables**: a table whose rows describe anonymous visitor events (no `user_id`, no IP, no IP hash, no other identifier of a person) is not personal data of the list owner and stays out of the export, even when it is transitively linked to `users` (e.g. `affiliate_clicks` → `item_sources` → … → `lists`). Its schema file must state this with a `// RGPD:` comment, and adding any personal identifier to it later removes the exception.

Once the ZIP-of-CSVs streaming architecture (KEI-37) lands, adding an entity = one new CSV file in the ZIP + one new key in the JSON payload.

## Commands

```bash
npm run dev          # Start dev server
npm test             # Run tests (add -- --run for single pass)
npm run lint         # ESLint
npm run format       # Prettier
npm run sdk:watch    # Recompile packages/sdk on change
npm run db:generate  # Generate Drizzle migrations
npm run db:migrate   # Apply migrations
```

## Environment

Validated at startup via Zod in `src/config/env.ts`. Will `process.exit(1)` if invalid.
Required variable: `DATABASE_URL`. All others have defaults.
