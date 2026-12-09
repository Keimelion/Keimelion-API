import { zValidator } from '@hono/zod-validator'
import { listInviteParamSchema } from '../../../../shared/schemas/params.js'
import { authMiddleware, getAuthUser } from '../../../../shared/middlewares/auth.js'
import {
  getList,
  listOwnershipMiddleware,
} from '../../../../shared/middlewares/list-access.middleware.js'
import { RATE_LIMITS } from '../../../../shared/utils/rate-limiter.js'
import { validationErrorHandler } from '../../../../shared/utils/validation.js'
import { jsonResult } from '../../../../shared/utils/response.js'
import type { FeatureRouter } from '../../../../shared/types/app.js'
import { resendListInvite } from '../../collaborators.service.js'

export function mountResendInvite(router: FeatureRouter): void {
  router.post(
    '/:id/collaborators/invites/:inviteId/resend',
    authMiddleware,
    RATE_LIMITS.SENSITIVE(),
    zValidator('param', listInviteParamSchema, validationErrorHandler),
    listOwnershipMiddleware({ paramName: 'id', hideFromNonMembers: true }),
    async (context) => {
      const { inviteId } = context.req.valid('param')
      return jsonResult(
        context,
        await resendListInvite(getList(context), getAuthUser(context), inviteId),
      )
    },
  )
}
