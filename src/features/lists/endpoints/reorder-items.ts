import { zValidator } from '@hono/zod-validator'
import { HttpStatus } from '@keimelion/sdk/enums'
import { listsReorderItemsRequestSchema } from '@keimelion/sdk/schemas'
import { authMiddleware } from '../../../shared/middlewares/auth.js'
import {
  getList,
  listContributorMiddleware,
} from '../../../shared/middlewares/list-access.middleware.js'
import { RATE_LIMITS } from '../../../shared/utils/rate-limiter.js'
import { jsonResult } from '../../../shared/utils/response.js'
import { validationErrorHandler } from '../../../shared/utils/validation.js'
import { uuidParamSchema } from '../../../shared/schemas/params.js'
import type { FeatureRouter } from '../../../shared/types/app.js'
import { reorderListItems } from '../list-editor.service.js'

export function mountReorderListItems(router: FeatureRouter): void {
  router.put(
    '/:id/items/order',
    authMiddleware,
    RATE_LIMITS.STANDARD(),
    zValidator('param', uuidParamSchema, validationErrorHandler),
    zValidator('json', listsReorderItemsRequestSchema, validationErrorHandler),
    listContributorMiddleware({ paramName: 'id' }),
    async (context) => {
      const result = await reorderListItems(getList(context).id, context.req.valid('json'))
      if (result.httpStatus !== HttpStatus.NO_CONTENT) return jsonResult(context, result)
      return context.body(null, HttpStatus.NO_CONTENT)
    },
  )
}
