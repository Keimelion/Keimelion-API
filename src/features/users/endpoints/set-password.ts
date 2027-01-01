import { zValidator } from '@hono/zod-validator'
import { usersSetPasswordRequestSchema } from '@keimelion/sdk/schemas'
import { RATE_LIMITS } from '../../../shared/utils/rate-limiter.js'
import { validationErrorHandler } from '../../../shared/utils/validation.js'
import { authMiddleware, getAuthUser } from '../../../shared/middlewares/auth.js'
import { jsonResult } from '../../../shared/utils/response.js'
import { setPassword } from '../users.sign-in-methods.service.js'
import type { FeatureRouter } from '../../../shared/types/app.js'

export function mountSetPassword(router: FeatureRouter): void {
  router.post(
    '/me/set-password',
    authMiddleware,
    RATE_LIMITS.STRICT(),
    zValidator('json', usersSetPasswordRequestSchema, validationErrorHandler),
    async (context) => {
      const user = getAuthUser(context)
      return jsonResult(context, await setPassword(user.id, context.req.valid('json')))
    },
  )
}
