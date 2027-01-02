import { zValidator } from '@hono/zod-validator'
import { HttpStatus } from '@keimelion/sdk/enums'
import { adminCategoriesReorderRequestSchema } from '@keimelion/sdk/schemas'
import { adminOnly } from '../../../../shared/middlewares/admin-only.js'
import { jsonResult } from '../../../../shared/utils/response.js'
import { validationErrorHandler } from '../../../../shared/utils/validation.js'
import { getAuthUser } from '../../../../shared/middlewares/auth.js'
import { RATE_LIMITS } from '../../../../shared/utils/rate-limiter.js'
import type { FeatureRouter } from '../../../../shared/types/app.js'
import { reorderCategories } from '../admin-categories.service.js'

export function mountReorderCategories(router: FeatureRouter): void {
  router.put(
    '/order',
    ...adminOnly,
    RATE_LIMITS.STANDARD(),
    zValidator('json', adminCategoriesReorderRequestSchema, validationErrorHandler),
    async (context) => {
      const admin = getAuthUser(context)
      const result = await reorderCategories(admin.id, context.req.valid('json'))
      if (result.httpStatus !== HttpStatus.NO_CONTENT) return jsonResult(context, result)
      return context.body(null, HttpStatus.NO_CONTENT)
    },
  )
}
