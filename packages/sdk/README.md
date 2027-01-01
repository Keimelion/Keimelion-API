# @keimelion/sdk

Official TypeScript SDK for the [Keimelion](https://keimelion.app) API.

It is the **single source of truth for the API contract**: request and response Zod schemas,
enums, error codes and a typed `fetch`-based HTTP client. The API itself imports its contract
schemas from this package, and every consumer (frontend, Chrome extension, back-office)
installs it from npm.

| Subpath                  | Content                                                                                                                                                                           |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@keimelion/sdk/schemas` | Zod request / response schemas + their `XInput` / `XParsed` types, shared primitives (pagination, password, username, slug, url, currency, sort), error envelope, refine messages |
| `@keimelion/sdk/enums`   | `ErrorCode`, `HttpStatus`, `HttpMethod`, `HttpHeader` and every domain enum (`UserRoles`, `ItemStatuses`, `SupportedCurrencies`…)                                                 |
| `@keimelion/sdk/client`  | `createClient`, `ApiError`, `HttpClient`                                                                                                                                          |

Every API endpoint is reachable from the same client: user-facing domains on `client.<domain>`
(`lists`, `collaborators`, `listItems`, `items`, `categories`, `occasionTypes`, `tags`, `users`,
`reservations`, `feedback`, `public`, `health`, `auth`, `reports`) and admin resources on
`client.admin.<resource>` (`users`, `lists`, `items`, `categories`, `shops`, `tags`,
`occasionTypes`, `feedback`, `reservations`, `collaboratorInvites`, `reports`, `stats`).

Runs in browsers, Node.js ≥ 20 and MV3 service workers: the sources never import Node-only
modules, an ORM, an HTTP framework or a DB driver (enforced by ESLint in CI).

## Install

```bash
npm install @keimelion/sdk zod
```

`zod` (`^4.5.0`) is a **peer dependency**: it is never bundled, your app provides it.
The package is public on npmjs — no registry token, `.npmrc` or build secret is needed.

## Usage

```ts
import { ApiError, createClient } from '@keimelion/sdk/client'
import { ErrorCode } from '@keimelion/sdk/enums'

const client = createClient({
  baseUrl: 'https://api.keimelion.app',
  getToken: async () => (await storage.get('accessToken')) ?? null,
  // fetch: customFetch, // optional, defaults to globalThis.fetch
  // timeoutMs: 10_000, // optional, defaults to 30 s; null disables it
})

try {
  const { accessToken, refreshToken, user } = await client.auth.login({
    email: 'jane@example.com',
    password: 'secret',
  })
  user.createdAt // Date — ISO timestamps are decoded into Date objects

  const rotated = await client.auth.refresh({ refreshToken })
  await client.auth.logout({ refreshToken: rotated.refreshToken })
} catch (error) {
  if (error instanceof ApiError && error.code === ErrorCode.UNPROCESSABLE_ENTITY) {
    console.log(error.status, error.message, error.issues) // [{ path, message, code }]
  }
  throw error
}
```

- `getToken` may be sync or async; when it returns `null` no `Authorization` header is sent.
- Requests are **not** validated client-side (the API is the authority). Responses are parsed
  with the SDK schema: a body that does not match throws `ApiError` with
  `code: 'INVALID_RESPONSE'` (`ClientErrorCode.INVALID_RESPONSE`), the Zod error as `cause`.
- Any API error (`{ message, code, metadata }`) throws `ApiError` exposing `status`, `code`,
  `message`, `metadata` and `issues` (`metadata.issues` of a 422, `[]` otherwise).
- When no HTTP response is received, the client also throws `ApiError`, with `status: 0` and
  the original error as `cause`: `NETWORK_ERROR` (offline, DNS, CORS), `TIMEOUT` (`timeoutMs`
  elapsed) or `ABORTED` (the caller's `signal` fired). `ApiError` is the only error type a
  consumer has to handle.
- `message` is an English developer message, never meant for end users: UIs translate from
  `code` (and `issues[].code` for a 422).

### Automatic session refresh

Pass `onUnauthorized` to renew the session when a request gets a 401:

```ts
const client = createClient({
  baseUrl,
  getToken: () => storage.accessToken,
  onUnauthorized: async () => {
    if (!storage.refreshToken) return false
    const tokens = await client.auth.refresh({ refreshToken: storage.refreshToken })
    storage.save(tokens)
    return true // replay the failed requests with the new getToken() value
  },
})
```

- Concurrent 401s share one call, and each failed request is replayed exactly once. A 401 that
  arrives after the refresh finished is simply replayed, without refreshing again.
- Resolve `false` to give up: the caller gets the original 401. If the handler rejects with an
  `ApiError` (for example the 403 `EMAIL_NOT_VERIFIED` thrown by `client.auth.refresh`), the
  caller gets that error unchanged; any other rejection surfaces as the original 401 with the
  handler's error as `cause`.
- It only applies to requests authenticated through `getToken`: public routes and explicit
  tokens (`rsv_…`) never trigger it, so `client.auth.refresh` cannot recurse.
- `client.auth.register` signs the account in right away (`accessToken` + `refreshToken`). It
  throws a 409 `CONFLICT` when the email already has an account and a 409 `USERNAME_TAKEN` when
  another account uses the username; `client.users.updateProfile` throws the same
  `USERNAME_TAKEN`. An
  unverified account can log in and refresh until `user.emailVerificationDeadlineAt` (account
  creation + the API grace period, `null` once verified); from that instant `client.auth.login`
  and `client.auth.refresh` throw a 403 `EMAIL_NOT_VERIFIED` (the refresh token is kept and
  works once the email is verified). `client.auth.resendVerification` sends a new verification
  link and always answers the same generic message; a resend within
  `RESEND_VERIFICATION_COOLDOWN_SECONDS` of the previous link sends nothing.
- `client.auth.verifyEmail` answers `{ message, userId, alreadyVerified }`. A used link keeps
  answering until it expires, with `alreadyVerified: true`; an expired, unknown or replaced link
  throws a 400 `BAD_REQUEST`. Compare `userId` with the stored user before resuming a stored
  session: the link may belong to another account than the one signed in on the device.
- `client.auth.loginWithProvider(provider, { code, codeVerifier, acceptsTerms })` signs in with an
  external service, one of `EXTERNAL_PROVIDER_VALUES` (`google`). It trades the code the provider
  hands to the web app (`WEB_APP_URL/auth/<provider>/callback`, PKCE `S256`) for a session shaped as
  a login, plus `isNewAccount`: `true` when this first sign-in created the account. `acceptsTerms`
  says that the visitor started from a page showing the terms: without it no account is created, and
  an unknown one is a 404 `OAUTH_ACCOUNT_NOT_FOUND`, whose `metadata`
  (`externalAccountNotFoundMetadataSchema`) holds the `email` and a `signUpToken` valid ten minutes.
  Ask the visitor, then `client.auth.signUpWithProvider(provider, { signUpToken })` creates the
  account and answers the same session. It also throws a 400 `INVALID_OAUTH_CODE` (used
  or expired code), a 403 `OAUTH_EMAIL_NOT_VERIFIED` (the provider has not verified the email), a
  409 `OAUTH_EMAIL_TAKEN` (another account uses the email: accounts are never merged), a 502
  `OAUTH_PROVIDER_UNAVAILABLE` (the provider failed, retry), or a 404 `NOT_FOUND` when the API has
  no credentials for this provider.
- `client.auth.createExtensionCode()` (signed in) answers a single-use `code` valid
  `EXTENSION_CODE_TTL_SECONDS`, and `client.auth.exchangeExtensionCode({ code })` (public) trades
  it for a new session, shaped as a login. This is how the web app signs the browser extension in
  without handing over its own refresh token: the API rotates a refresh token on every use, so two
  holders of one token sign each other out. A used, expired or unknown code throws a 400
  `INVALID_EXTENSION_CODE`.

### File uploads and downloads

`client.auth.register`, `client.lists.addItem`, `client.admin.items.create/update` and
`client.users.updateProfile` take the JSON input or a `FormData`, sent as multipart. The file
goes in the `image` field, arrays are JSON-encoded strings and booleans are `'true'` /
`'false'`:

```ts
const form = new FormData()
form.set('name', 'Headphones')
form.set('tags', JSON.stringify(['audio']))
form.set('image', file)
await client.lists.addItem(listId, form)
```

`client.users.exportData({ format: 'csv' })` returns the RGPD export ZIP as a `Blob`, without
Zod parsing (`format` defaults to `'json'`, also returned as a `Blob`). The client timeout
covers the whole download: raise `timeoutMs` if exports can take longer than 30 s.

### Admin list filters

Admin list methods accept the API's bracket filters, typed per resource from the declared
operators. Keys of `in` and `between` end with `[]` so a single value still reaches the API as
an array:

```ts
await client.admin.users.list({
  sort: 'createdAt:desc',
  'email[ilike]': 'jane',
  'role[in][]': ['admin'],
  'deletedAt[isNull]': 'true',
})
```

Sort fields and filter operators are exported per resource (`ADMIN_REPORTS_SORT_FIELDS`,
`ADMIN_REPORTS_FILTERS`, `AdminReportsListFilters`…). `GET /v1/lists` and
`GET /v1/users/me/reservations` only sort (`LIST_SORT_FIELDS`, `RESERVATION_SORT_FIELDS`), and
`client.admin.reservations.list` filters through plain query params (`userId`, `listId`…).

### Admin daily stats

`client.admin.stats.get({ days })` returns the daily activity counters the API computes once a
day for the previous UTC day, most recent first, over the last `days` days
(`ADMIN_STATS_DEFAULT_DAYS` = 30, at most `ADMIN_STATS_MAX_DAYS` = 365). A day the API has not
computed is absent from `items`, never zero-filled: the consumer decides how to show it.

### Anonymous reservations

`client.reservations.create()` returns a `token` (`rsv_…`) for an anonymous reservation; pass it
back with `client.reservations.get(id, { reservationToken })` and `delete(id, { reservationToken })`.

### Picking only the domains you need

`createClient()` instantiates every domain. A consumer that only needs a few (e.g. the
extension) composes the core HTTP client with the domain factories, so bundlers drop the rest:

```ts
import { createAuthClient, createHttpClient } from '@keimelion/sdk/client'

const http = createHttpClient({ baseUrl, getToken })
const auth = createAuthClient(http)
```

### Client layout (for SDK contributors)

```
src/client/
  _core/          http-client.ts, api-error.ts — transport, shared by every domain
  <domain>/       <domain>.client.ts (createXClient(http)) + <domain>.paths.ts
  admin/<res>/    one folder per admin resource, composed into client.admin.<res>
  create-client.ts
```

A domain method describes its request declaratively; `HttpClient.request` does the rest:

```ts
http.request({
  method: HttpMethod.GET,
  path: '/v1/lists/:id', // `:name` segments are filled from pathParams, URL-encoded
  pathParams: { id },
  query: { page: 2, 'title[ilike]': 'xmas', tag: ['a', 'b'] }, // nullish values are skipped
  auth: RequestAuthMode.NONE, // public route; or { token: 'rsv_…' } to bypass getToken
  signal, // AbortSignal, forwarded to fetch
  responseSchema: listsGetResponseSchema, // noContentResponseSchema for a 204
})
```

`http.requestBlob({ method, path, … })` is the same without `responseSchema`, for binary
downloads.

### Using the schemas

```ts
import { loginResponseSchema, type LoginRequestInput } from '@keimelion/sdk/schemas'

const session = loginResponseSchema.parse(json) // session.user.createdAt is a Date
```

## Contract conventions

- `@keimelion/sdk/schemas` re-exports every domain **flat**, so every exported name must be
  unique across the whole package (a collision fails `tsc` with TS2308). Name schemas
  `<domain><Action><Kind>Schema`, where `<Kind>` is `Request`, `Response`, `Query` or
  `Params`: `listsCreateRequestSchema`, `adminUsersListQuerySchema`,
  `reservationsCancelResponseSchema`. Auth actions are unique on their own, so auth keeps
  `loginRequestSchema`, `refreshResponseSchema`… Entity shapes reused across endpoints are
  `<entity>DetailSchema` / `<entity>SummarySchema` (`userDetailSchema`).
- A schema used by more than one domain lives in `src/schemas/_shared/` (e.g.
  `imageDetailSchema`, `userDetailSchema`, `emailSchema`), never in one domain imported by
  another.
- Every schema exports **two types** next to it: `XInput = z.input<typeof xSchema>` (what a
  caller sends / what is on the wire) and `XParsed = z.output<typeof xSchema>` (what the API
  handler receives / what the client returns). CI fails if one is missing.
- Response schemas are plain `z.object` (unknown keys are **stripped**, not rejected), so
  additive API fields are non-breaking for older clients. Adding an **enum value** is not:
  the other apps must move to the new SDK before the API starts sending it.
- Sort fields are plain `as const` tuples passed to `sortQuerySchema`
  (`ADMIN_USERS_SORT_FIELDS`, `LIST_SORT_FIELDS`…).
- Timestamps (`*_at` columns) use a codec: ISO string on the wire ↔ `Date` once parsed.
- Calendar dates without a time (`*_date` columns, e.g. a future `event_date`) stay
  `YYYY-MM-DD` strings (`z.iso.date()`): turning them into a `Date` shifts the day depending
  on the viewer's timezone.
- Postgres `numeric` columns (prices, FX rates) are **strings** on the wire, never numbers.
- Response schemas never declare internal columns (password / token hashes, internal
  tokens).
- Enums are defined here and the API derives its `pgEnum`s from them: **changing an enum
  requires a paired DB migration in the API**.

## One PR for the contract and the API

The SDK lives in the API repo (`packages/sdk`). A change to an API request or response shape
updates the schemas, the client method, the endpoint and their tests in the same PR.

The API types its mappers on the SDK output types and asserts each happy-path response with
`schema.parse(...)` in its tests, so a drift fails `tsc` or the test suite.

## Local development

The API resolves the compiled package (`dist/`) through the npm workspace. From the repo root,
`npm install` and the `dev`, `build`, `lint`, `typecheck` and `test` scripts compile it first;
`npm run sdk:watch` recompiles it on change.

To try an unpublished SDK in another app (web, back-office, extension), use yalc:

```bash
# in packages/sdk
npm run build && npx yalc publish     # once
npm run dev                           # tsup --watch, `yalc push` after each build

# in the other app
npx yalc link @keimelion/sdk          # symlink, package.json and lockfile untouched
npm ci                                # back to the registry version when done
```

Always use `yalc link`, **never `yalc add`**: `add` rewrites `package.json` to
`file:.yalc/...` and breaks `npm ci` in CI.

## Scripts

| Script                    | Role                                                                                                        |
| ------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `npm run compile`         | `tsup` only (what the API needs)                                                                            |
| `npm run build`           | `tsup` (ESM-only + `.d.ts`), then zod-not-bundled check, `publint --strict`, `attw`                         |
| `npm run lint`            | ESLint (strict + stylistic type-checked, Node/server import guard) + schema type-export check               |
| `npm run typecheck`       | `tsc --noEmit` (strict, no `@types/node`)                                                                   |
| `npm test`                | Vitest                                                                                                      |
| `npm run test:pack [dir]` | `npm pack`, install the tarball + zod in a scratch project, import every subpath from ESM and type-check it |

## Release

The package shares the version of the API: a release of the repo publishes it with the same
number, even when the SDK did not change. `version` in this `package.json` is a placeholder, the
real one is set when publishing (see `docs/release-process.md` of
[Keimelion-Infra](https://github.com/Keimelion/Keimelion-Infra)).

- `dev → main` release: CI → semantic-release → build, `publint`, `attw`,
  `npm publish --provenance --access public`.
- Push to `dev` that changes `packages/sdk`: prerelease on the npm `dev` dist-tag
  (`npm install @keimelion/sdk@dev --save-exact`).

The package follows semver: a breaking change bumps the major version (`1.x → 2.0.0`). The
other Keimelion apps pin an exact version and move to a new one in their own PR.

## License

[MIT](./LICENSE)
