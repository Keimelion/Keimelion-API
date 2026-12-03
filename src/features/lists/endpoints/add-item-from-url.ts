import { zValidator } from '@hono/zod-validator'
import { listsAddItemFromUrlRequestSchema } from '@keimelion/sdk/schemas'
import { uuidParamSchema } from '../../../shared/schemas/params.js'
import { authMiddleware } from '../../../shared/middlewares/auth.js'
import { listContributorMiddleware } from '../../../shared/middlewares/list-access.middleware.js'
import { RATE_LIMITS } from '../../../shared/utils/rate-limiter.js'
import { validationErrorHandler } from '../../../shared/utils/validation.js'
import { jsonResult } from '../../../shared/utils/response.js'
import type { FeatureRouter } from '../../../shared/types/app.js'
import { previewItemFromUrl } from '../add-item-from-url.service.js'

export function mountAddItemFromUrl(router: FeatureRouter): void {
  router.post(
    '/:id/items/from-url',
    authMiddleware,
    RATE_LIMITS.URL_SCRAPE(),
    zValidator('param', uuidParamSchema, validationErrorHandler),
    zValidator('json', listsAddItemFromUrlRequestSchema, validationErrorHandler),
    listContributorMiddleware({ paramName: 'id' }),
    async (context) => jsonResult(context, await previewItemFromUrl(context.req.valid('json'))),
  )
}
