import { zValidator } from '@hono/zod-validator'
import { HttpStatus } from '@keimelion/sdk/enums'
import { authMiddleware, getAuthUser } from '../../../../shared/middlewares/auth.js'
import { listSlugParamSchema } from '../../../../shared/schemas/params.js'
import { RATE_LIMITS } from '../../../../shared/utils/rate-limiter.js'
import { jsonResult } from '../../../../shared/utils/response.js'
import { validationErrorHandler } from '../../../../shared/utils/validation.js'
import { removeViewedList } from '../viewed-lists.service.js'
import type { FeatureRouter } from '../../../../shared/types/app.js'

export function mountRemoveViewedList(router: FeatureRouter): void {
  router.delete(
    '/:slug',
    authMiddleware,
    RATE_LIMITS.STANDARD(),
    zValidator('param', listSlugParamSchema, validationErrorHandler),
    async (context) => {
      const user = getAuthUser(context)
      const { slug } = context.req.valid('param')
      const result = await removeViewedList(user.id, slug)
      if (result.httpStatus !== HttpStatus.NO_CONTENT) return jsonResult(context, result)
      return context.body(null, HttpStatus.NO_CONTENT)
    },
  )
}
