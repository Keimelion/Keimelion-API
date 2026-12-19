import { zValidator } from '@hono/zod-validator'
import { inviteIdParamSchema } from '../../../../shared/schemas/params.js'
import { authMiddleware, getAuthUser } from '../../../../shared/middlewares/auth.js'
import { RATE_LIMITS } from '../../../../shared/utils/rate-limiter.js'
import { validationErrorHandler } from '../../../../shared/utils/validation.js'
import { jsonResult } from '../../../../shared/utils/response.js'
import type { FeatureRouter } from '../../../../shared/types/app.js'
import { acceptListInviteById } from '../../collaborators.service.js'

export function mountAcceptInviteById(router: FeatureRouter): void {
  router.post(
    '/invites/:inviteId/accept',
    authMiddleware,
    RATE_LIMITS.STANDARD(),
    zValidator('param', inviteIdParamSchema, validationErrorHandler),
    async (context) => {
      const { inviteId } = context.req.valid('param')
      return jsonResult(context, await acceptListInviteById(getAuthUser(context), inviteId))
    },
  )
}
