import { zValidator } from '@hono/zod-validator'
import { usersRequestEmailChangeRequestSchema } from '@keimelion/sdk/schemas'
import { resolveEmailLocale } from '../../../shared/mail/mail.locale.js'
import { RATE_LIMITS } from '../../../shared/utils/rate-limiter.js'
import { validationErrorHandler } from '../../../shared/utils/validation.js'
import { authMiddleware, getAuthUser } from '../../../shared/middlewares/auth.js'
import { jsonResult } from '../../../shared/utils/response.js'
import { requestEmailChange } from '../users.email-change.service.js'
import type { FeatureRouter } from '../../../shared/types/app.js'

export function mountRequestEmailChange(router: FeatureRouter): void {
  router.post(
    '/me/request-email-change',
    authMiddleware,
    RATE_LIMITS.STRICT(),
    zValidator('json', usersRequestEmailChangeRequestSchema, validationErrorHandler),
    async (context) => {
      const user = getAuthUser(context)
      const input = context.req.valid('json')
      const emailLocale = resolveEmailLocale(context.req.header('Accept-Language'))
      return jsonResult(context, await requestEmailChange(user.id, input, emailLocale))
    },
  )
}
