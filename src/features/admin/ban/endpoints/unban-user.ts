import { zValidator } from '@hono/zod-validator'
import { RATE_LIMITS } from '../../../../shared/utils/rate-limiter.js'
import { validationErrorHandler } from '../../../../shared/utils/validation.js'
import { uuidParamSchema } from '../../../../shared/schemas/params.js'
import { getAuthUser } from '../../../../shared/middlewares/auth.js'
import { adminOrModerator } from '../../../../shared/middlewares/admin-or-moderator.js'
import { jsonResult } from '../../../../shared/utils/response.js'
import type { FeatureRouter } from '../../../../shared/types/app.js'
import { unbanUser } from '../admin-ban.service.js'

export function mountUnbanUser(router: FeatureRouter): void {
  router.patch(
    '/:id/unban',
    ...adminOrModerator,
    RATE_LIMITS.STANDARD(),
    zValidator('param', uuidParamSchema, validationErrorHandler),
    async (context) => {
      const actor = getAuthUser(context)
      const { id } = context.req.valid('param')
      return jsonResult(context, await unbanUser(actor.id, id))
    },
  )
}
