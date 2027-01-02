import { rateLimiter } from 'hono-rate-limiter'
import { bodyLimit } from 'hono/body-limit'
import type { Context, MiddlewareHandler, Next } from 'hono'
import { ErrorCode } from '@keimelion/sdk/enums'
import type { ApiErrorBodyParsed } from '@keimelion/sdk/schemas'
import { HonoContextKey } from '../enums/context-key.js'
import { env } from '../../config/env.js'
import { errorMap, sendError } from './response.js'
import { ONE_HOUR_MS, ONE_MINUTE_MS } from './time.js'
import type { AppVariables } from '../types/app.js'
import type { User } from '../../db/entities/users/users.schema.js'

const TEN_MINUTES_MS = 10 * ONE_MINUTE_MS
const MULTIPART_FIELDS_OVERHEAD_BYTES = 64 * 1024
const MULTIPART_CONTENT_TYPE = 'multipart/form-data'

export function getClientIp(context: Context): string {
  return (
    context.req.header('x-forwarded-for') ?? context.req.header('cf-connecting-ip') ?? 'unknown'
  )
}

export function createRateLimiter(limit: number, windowMs: number = ONE_MINUTE_MS) {
  return rateLimiter({
    windowMs,
    limit,
    standardHeaders: 'draft-6',
    keyGenerator: getClientIp,
    handler: () => sendError(ErrorCode.RATE_LIMIT_EXCEEDED),
  })
}

// Must be mounted AFTER authMiddleware: counts per account, so staff behind one IP do not share a quota.
function createAccountRateLimiter(limit: number, windowMs: number) {
  return rateLimiter<{ Variables: AppVariables }>({
    windowMs,
    limit,
    standardHeaders: 'draft-6',
    keyGenerator: (context) => context.get(HonoContextKey.USER).id,
    handler: () => sendError(ErrorCode.RATE_LIMIT_EXCEEDED),
  })
}

// STRICT — hot credential paths: brute-force surface (login, logout, change-password).
// STANDARD — normal writes, signup included.
// ADMIN — back-office routes, per account: moderation and catalog work chain many quick requests.
// SENSITIVE — side-effect-heavy or brute-force-resistant paths: password reset and email verification
// flows, token refresh.
// UPLOAD — image uploads: expensive (sharp decode + webp encode × 3) and disk-bound; tighter than STANDARD.
// PUBLIC — unauthenticated reads (shared list by slug, inspiration lists, item source redirects). Looser
// than STANDARD: a visitor opens many lists in a row, and people behind one IP share the quota. Still
// bounded because the anonymous surface is a scraping target.
// URL_SCRAPE — add-by-URL: each call makes the API fetch a third-party page and its image, so it is
// tighter than STANDARD to keep the API from being used as an outbound request amplifier.
export const RATE_LIMITS = {
  STRICT: () => createRateLimiter(5, ONE_MINUTE_MS),
  STANDARD: () => createRateLimiter(20, ONE_MINUTE_MS),
  ADMIN: () => createAccountRateLimiter(120, ONE_MINUTE_MS),
  SENSITIVE: () => createRateLimiter(10, TEN_MINUTES_MS),
  UPLOAD: () => createRateLimiter(10, ONE_MINUTE_MS),
  PUBLIC: () => createRateLimiter(60, ONE_MINUTE_MS),
  URL_SCRAPE: () => createRateLimiter(10, ONE_MINUTE_MS),
} as const

// Picks the limiter according to the caller's auth state. Must be mounted AFTER
// optionalAuthMiddleware so that HonoContextKey.USER is populated.
export function authAwareRateLimiter(
  authenticated: MiddlewareHandler,
  anonymous: MiddlewareHandler,
): MiddlewareHandler<{ Variables: AppVariables }> {
  return async (context, next) => {
    const user = context.get(HonoContextKey.USER) as User | undefined
    const limiter = user ? authenticated : anonymous
    return limiter(context, next)
  }
}

const uploadBodyLimit = bodyLimit({
  maxSize: env.UPLOADS_MAX_SIZE_BYTES + MULTIPART_FIELDS_OVERHEAD_BYTES,
  onError: () => sendError(ErrorCode.PAYLOAD_TOO_LARGE),
})

// Multipart upload routes: the given middleware (typically RATE_LIMITS.UPLOAD) runs first, then the
// body size cap rejects oversized bodies before Hono's parseBody buffers them in memory.
export function multipartOnly(middleware: MiddlewareHandler): MiddlewareHandler {
  return async (context, next) => {
    const contentType = context.req.header('Content-Type') ?? ''
    if (!contentType.toLowerCase().startsWith(MULTIPART_CONTENT_TYPE)) return next()
    return middleware(context, () => runUploadBodyLimit(context, next))
  }
}

// JSON routes where one optional field makes the API fetch a remote resource (imageUrl on add item): only
// the requests carrying that field also go through the given limiter (typically RATE_LIMITS.URL_SCRAPE).
// Every non-multipart body is checked, whatever its Content-Type: parseJsonOrMultipart reads them all as
// JSON, so keying on application/json would let a text/plain body skip the limiter.
// Hono caches the parsed body, so the route reads it again for free.
export function jsonFieldOnly(field: string, middleware: MiddlewareHandler): MiddlewareHandler {
  return async (context, next) => {
    const contentType = context.req.header('Content-Type') ?? ''
    if (contentType.toLowerCase().startsWith(MULTIPART_CONTENT_TYPE)) return next()
    if (!hasJsonField(await readJsonBody(context), field)) return next()
    return middleware(context, next)
  }
}

async function readJsonBody(context: Context): Promise<unknown> {
  try {
    return await context.req.json()
  } catch {
    return null
  }
}

function hasJsonField(body: unknown, field: string): boolean {
  return typeof body === 'object' && body !== null && field in body
}

async function runUploadBodyLimit(
  context: Parameters<MiddlewareHandler>[0],
  next: Next,
): Promise<void> {
  const outcome: unknown = await uploadBodyLimit(context, next)
  if (outcome instanceof Response) context.res = outcome
}

// Per-user when authenticated (keyed on user.id so a single account cannot bypass by rotating IPs),
// per-IP for anonymous callers. Must be mounted AFTER optionalAuthMiddleware so that
// HonoContextKey.USER is populated.
function feedbackKeyGenerator(
  prefix: string,
): (context: Context<{ Variables: AppVariables }>) => string {
  return (context) => {
    // optionalAuthMiddleware may skip setting USER when the request is anonymous,
    // so the typed value can be undefined at runtime despite the AppVariables shape.
    const user = context.get(HonoContextKey.USER) as User | undefined
    if (user) return `${prefix}:user:${user.id}`
    return `${prefix}:ip:${getClientIp(context)}`
  }
}

// Uses context.json(...) so RateLimit-* and Retry-After headers set by hono-rate-limiter
// via c.header(...) are merged into the final response.
function feedbackRateLimitHandler(context: Context): Response {
  const { status, message } = errorMap[ErrorCode.RATE_LIMIT_EXCEEDED]
  const body: ApiErrorBodyParsed = { message, code: ErrorCode.RATE_LIMIT_EXCEEDED, metadata: {} }
  return context.json(body, status)
}

export function createFeedbackRateLimiters(): [MiddlewareHandler, MiddlewareHandler] {
  return [
    rateLimiter({
      windowMs: ONE_MINUTE_MS,
      limit: env.FEEDBACK_RATE_LIMIT_PER_MINUTE,
      standardHeaders: 'draft-6',
      keyGenerator: feedbackKeyGenerator('feedback:min'),
      handler: feedbackRateLimitHandler,
    }),
    rateLimiter({
      windowMs: ONE_HOUR_MS,
      limit: env.FEEDBACK_RATE_LIMIT_PER_HOUR,
      standardHeaders: 'draft-6',
      keyGenerator: feedbackKeyGenerator('feedback:hour'),
      handler: feedbackRateLimitHandler,
    }),
  ]
}
