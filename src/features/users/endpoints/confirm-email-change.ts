import { zValidator } from '@hono/zod-validator'
import { usersConfirmEmailChangeRequestSchema } from '@keimelion/sdk/schemas'
import { RATE_LIMITS } from '../../../shared/utils/rate-limiter.js'
import { validationErrorHandler } from '../../../shared/utils/validation.js'
import { jsonResult } from '../../../shared/utils/response.js'
import { confirmEmailChange } from '../users.email-change.service.js'
import type { FeatureRouter } from '../../../shared/types/app.js'

export function mountConfirmEmailChange(router: FeatureRouter): void {
  router.post(
    '/me/confirm-email-change',
    RATE_LIMITS.SENSITIVE(),
    zValidator('json', usersConfirmEmailChangeRequestSchema, validationErrorHandler),
    async (context) => {
      const input = context.req.valid('json')
      return jsonResult(context, await confirmEmailChange(input))
    },
  )
}
