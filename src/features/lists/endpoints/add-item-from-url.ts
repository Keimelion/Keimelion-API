import { zValidator } from '@hono/zod-validator'
import { listsAddItemFromUrlRequestSchema } from '@keimelion/sdk/schemas'
import { uuidParamSchema } from '../../../shared/schemas/params.js'
import { authMiddleware, getAuthUser } from '../../../shared/middlewares/auth.js'
import {
  getList,
  listContributorMiddleware,
} from '../../../shared/middlewares/list-access.middleware.js'
import { RATE_LIMITS } from '../../../shared/utils/rate-limiter.js'
import { validationErrorHandler } from '../../../shared/utils/validation.js'
import { jsonResult } from '../../../shared/utils/response.js'
import type { FeatureRouter } from '../../../shared/types/app.js'
import { addItemFromUrl } from '../add-item-from-url.service.js'

export function mountAddItemFromUrl(router: FeatureRouter): void {
  router.post(
    '/:id/items/from-url',
    authMiddleware,
    RATE_LIMITS.URL_SCRAPE(),
    zValidator('param', uuidParamSchema, validationErrorHandler),
    zValidator('json', listsAddItemFromUrlRequestSchema, validationErrorHandler),
    listContributorMiddleware({ paramName: 'id' }),
    async (context) => {
      const user = getAuthUser(context)
      return jsonResult(
        context,
        await addItemFromUrl({
          listId: getList(context).id,
          userId: user.id,
          request: context.req.valid('json'),
        }),
      )
    },
  )
}
