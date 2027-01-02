import { zValidator } from '@hono/zod-validator'
import { adminUsersBanRequestSchema } from '@keimelion/sdk/schemas'
import { RATE_LIMITS } from '../../../../shared/utils/rate-limiter.js'
import { validationErrorHandler } from '../../../../shared/utils/validation.js'
import { uuidParamSchema } from '../../../../shared/schemas/params.js'
import { getAuthUser } from '../../../../shared/middlewares/auth.js'
import { adminOrModerator } from '../../../../shared/middlewares/admin-or-moderator.js'
import { jsonResult } from '../../../../shared/utils/response.js'
import type { FeatureRouter } from '../../../../shared/types/app.js'
import { banUser } from '../admin-ban.service.js'

export function mountBanUser(router: FeatureRouter): void {
  router.patch(
    '/:id/ban',
    ...adminOrModerator,
    RATE_LIMITS.STANDARD(),
    zValidator('param', uuidParamSchema, validationErrorHandler),
    zValidator('json', adminUsersBanRequestSchema, validationErrorHandler),
    async (context) => {
      const actor = getAuthUser(context)
      const { id } = context.req.valid('param')
      const { reason } = context.req.valid('json')
      return jsonResult(context, await banUser(actor.id, id, reason))
    },
  )
}
