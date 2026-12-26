import type { MiddlewareHandler } from 'hono'
import { ErrorCode } from '@keimelion/sdk/enums'
import { HonoContextKey } from '../enums/context-key.js'
import { sendError } from '../utils/response.js'
import { isStaffRole } from '../utils/staff-role.js'
import type { AppVariables } from '../types/app.js'

export const requireAdminOrModeratorMiddleware: MiddlewareHandler<{
  Variables: AppVariables
}> = async (context, next) => {
  const user = context.get(HonoContextKey.USER)

  if (!isStaffRole(user.role)) {
    return sendError(ErrorCode.FORBIDDEN)
  }

  return next()
}
