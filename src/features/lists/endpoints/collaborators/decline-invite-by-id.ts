import { zValidator } from '@hono/zod-validator'
import { HttpStatus } from '@keimelion/sdk/enums'
import { inviteIdParamSchema } from '../../../../shared/schemas/params.js'
import { authMiddleware, getAuthUser } from '../../../../shared/middlewares/auth.js'
import { RATE_LIMITS } from '../../../../shared/utils/rate-limiter.js'
import { validationErrorHandler } from '../../../../shared/utils/validation.js'
import { jsonResult } from '../../../../shared/utils/response.js'
import type { FeatureRouter } from '../../../../shared/types/app.js'
import { declineListInviteById } from '../../collaborators.service.js'

export function mountDeclineInviteById(router: FeatureRouter): void {
  router.post(
    '/invites/:inviteId/decline',
    authMiddleware,
    RATE_LIMITS.STANDARD(),
    zValidator('param', inviteIdParamSchema, validationErrorHandler),
    async (context) => {
      const { inviteId } = context.req.valid('param')
      const result = await declineListInviteById(getAuthUser(context), inviteId)
      if (result.httpStatus !== HttpStatus.NO_CONTENT) return jsonResult(context, result)
      return context.body(null, HttpStatus.NO_CONTENT)
    },
  )
}
