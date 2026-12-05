import { zValidator } from '@hono/zod-validator'
import { collaboratorsListInvitesQuerySchema } from '@keimelion/sdk/schemas'
import { authMiddleware, getAuthUser } from '../../../../shared/middlewares/auth.js'
import { RATE_LIMITS } from '../../../../shared/utils/rate-limiter.js'
import { validationErrorHandler } from '../../../../shared/utils/validation.js'
import { jsonResult } from '../../../../shared/utils/response.js'
import type { FeatureRouter } from '../../../../shared/types/app.js'
import { listMyListInvites } from '../../collaborators.service.js'

export function mountListMyInvites(router: FeatureRouter): void {
  router.get(
    '/invites',
    authMiddleware,
    RATE_LIMITS.STANDARD(),
    zValidator('query', collaboratorsListInvitesQuerySchema, validationErrorHandler),
    async (context) => {
      const user = getAuthUser(context)
      return jsonResult(context, await listMyListInvites(user, context.req.valid('query')))
    },
  )
}
