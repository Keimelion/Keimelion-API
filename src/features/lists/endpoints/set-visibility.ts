import { zValidator } from '@hono/zod-validator'
import { listsSetVisibilityRequestSchema } from '@keimelion/sdk/schemas'
import { authMiddleware } from '../../../shared/middlewares/auth.js'
import {
  getList,
  listOwnershipMiddleware,
} from '../../../shared/middlewares/list-access.middleware.js'
import { RATE_LIMITS } from '../../../shared/utils/rate-limiter.js'
import { jsonResult } from '../../../shared/utils/response.js'
import { validationErrorHandler } from '../../../shared/utils/validation.js'
import { uuidParamSchema } from '../../../shared/schemas/params.js'
import type { FeatureRouter } from '../../../shared/types/app.js'
import { setUserListVisibility } from '../lists.service.js'

export function mountSetListVisibility(router: FeatureRouter): void {
  router.put(
    '/:id/visibility',
    authMiddleware,
    RATE_LIMITS.STANDARD(),
    zValidator('param', uuidParamSchema, validationErrorHandler),
    zValidator('json', listsSetVisibilityRequestSchema, validationErrorHandler),
    listOwnershipMiddleware({ paramName: 'id', hideFromNonMembers: true }),
    async (context) => {
      const input = context.req.valid('json')
      return jsonResult(context, await setUserListVisibility(getList(context), input))
    },
  )
}
