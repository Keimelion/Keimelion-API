import { zValidator } from '@hono/zod-validator'
import { listsDuplicateRequestSchema } from '@keimelion/sdk/schemas'
import { authMiddleware, getAuthUser } from '../../../shared/middlewares/auth.js'
import { getLocale } from '../../../shared/middlewares/resolve-locale.js'
import { RATE_LIMITS } from '../../../shared/utils/rate-limiter.js'
import { jsonResult } from '../../../shared/utils/response.js'
import { validationErrorHandler } from '../../../shared/utils/validation.js'
import { uuidParamSchema } from '../../../shared/schemas/params.js'
import type { FeatureRouter } from '../../../shared/types/app.js'
import { duplicateUserList } from '../duplicate-list.service.js'

export function mountDuplicateList(router: FeatureRouter): void {
  router.post(
    '/:id/duplicate',
    authMiddleware,
    RATE_LIMITS.STRICT(),
    zValidator('param', uuidParamSchema, validationErrorHandler),
    zValidator('json', listsDuplicateRequestSchema, validationErrorHandler),
    async (context) => {
      const { id } = context.req.valid('param')
      const input = context.req.valid('json')
      return jsonResult(
        context,
        await duplicateUserList(getAuthUser(context), id, input, getLocale(context)),
      )
    },
  )
}
