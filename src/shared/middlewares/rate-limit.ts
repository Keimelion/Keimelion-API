import { rateLimiter } from 'hono-rate-limiter'
import type { MiddlewareHandler } from 'hono'
import { ErrorCode } from '@keimelion/sdk/enums'
import { env } from '../../config/env.js'
import { verifyJwt } from '../../features/auth/jwt.service.js'
import type { JwtPayload } from '../../features/auth/jwt.service.js'
import { HonoContextKey } from '../enums/context-key.js'
import type { AppVariables } from '../types/app.js'
import { extractBearerToken } from '../utils/bearer.js'
import { createRateLimiter } from '../utils/rate-limiter.js'
import { sendError } from '../utils/response.js'
import { isStaffRole } from '../utils/staff-role.js'

const visitorLimiter = createRateLimiter(env.RATE_LIMIT_MAX, env.RATE_LIMIT_WINDOW_MS)

const staffLimiter = rateLimiter<{ Variables: AppVariables }>({
  windowMs: env.RATE_LIMIT_WINDOW_MS,
  limit: env.RATE_LIMIT_STAFF_MAX,
  standardHeaders: 'draft-6',
  keyGenerator: (context) => context.get(HonoContextKey.JWT_PAYLOAD).userId,
  handler: () => sendError(ErrorCode.RATE_LIMIT_EXCEEDED),
})

// Runs before authentication, so the role comes from the signed token alone, without a DB query.
// A revoked token only gets the staff quota: authMiddleware still rejects it.
export const rateLimitMiddleware: MiddlewareHandler<{ Variables: AppVariables }> = async (
  context,
  next,
) => {
  const staffPayload = await resolveStaffPayload(context.req.header('Authorization'))
  if (!staffPayload) return visitorLimiter(context, next)
  context.set(HonoContextKey.JWT_PAYLOAD, staffPayload)
  return staffLimiter(context, next)
}

async function resolveStaffPayload(authHeader: string | undefined): Promise<JwtPayload | null> {
  const token = extractBearerToken(authHeader)
  if (!token) return null
  const payload = await verifyJwt(token)
  if (!payload || !isStaffRole(payload.role)) return null
  return payload
}
