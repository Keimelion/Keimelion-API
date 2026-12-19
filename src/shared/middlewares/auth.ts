import type { Context, MiddlewareHandler } from 'hono'
import { ErrorCode } from '@keimelion/sdk/enums'
import { sendError } from '../utils/response.js'
import { verifyJwt } from '../../features/auth/jwt.service.js'
import type { JwtPayload } from '../../features/auth/jwt.service.js'
import { findUserById, updateLastActiveAt } from '../../db/entities/users/users.repository.js'
import { isEmailVerificationOverdue } from '../../db/entities/users/users.email-verification.js'
import { isTokenActive } from '../../db/entities/access-tokens/access-tokens.repository.js'
import { HonoContextKey } from '../enums/context-key.js'
import type { AppVariables } from '../types/app.js'
import type { User } from '../../db/entities/users/users.schema.js'
import { logger } from '../utils/logger.js'
import { extractBearerToken } from '../utils/bearer.js'

export function getAuthUser(context: Context<{ Variables: AppVariables }>): User {
  return context.get(HonoContextKey.USER)
}

export function getJwtPayload(context: Context<{ Variables: AppVariables }>): JwtPayload {
  return context.get(HonoContextKey.JWT_PAYLOAD)
}

export const authMiddleware: MiddlewareHandler<{ Variables: AppVariables }> = async (
  context,
  next,
) => {
  const payload = await resolveTokenPayload(context.req.header('Authorization'))

  if (!payload) {
    return sendError(ErrorCode.UNAUTHORIZED)
  }

  if (!payload.tokenId) {
    return sendError(ErrorCode.UNAUTHORIZED)
  }

  const user = await findUserById(payload.userId)

  if (!user || user.deletedAt) {
    return sendError(ErrorCode.UNAUTHORIZED)
  }

  if (user.bannedAt) {
    return sendError(ErrorCode.ACCOUNT_BANNED)
  }

  // An access token outlives the verification deadline: it stops working at the deadline too
  if (isEmailVerificationOverdue(user, new Date())) {
    return sendError(ErrorCode.EMAIL_NOT_VERIFIED)
  }

  const active = await isTokenActive(payload.tokenId)
  if (!active) {
    return sendError(ErrorCode.UNAUTHORIZED)
  }

  context.set(HonoContextKey.USER, user)
  context.set(HonoContextKey.JWT_PAYLOAD, payload)
  await next()
  void trackLastActiveAt(payload.userId)
  return
}

async function trackLastActiveAt(userId: string): Promise<void> {
  try {
    await updateLastActiveAt(userId)
  } catch (error: unknown) {
    logger.warn({ error }, 'Failed to update last_active_at')
  }
}

async function resolveTokenPayload(authHeader: string | undefined): Promise<JwtPayload | null> {
  const token = extractBearerToken(authHeader)
  if (!token) return null
  return verifyJwt(token)
}
