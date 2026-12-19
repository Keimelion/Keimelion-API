import { zValidator } from '@hono/zod-validator'
import { itemsPreviewFromUrlRequestSchema } from '@keimelion/sdk/schemas'
import { authMiddleware } from '../../../shared/middlewares/auth.js'
import { RATE_LIMITS } from '../../../shared/utils/rate-limiter.js'
import { validationErrorHandler } from '../../../shared/utils/validation.js'
import { jsonResult } from '../../../shared/utils/response.js'
import type { FeatureRouter } from '../../../shared/types/app.js'
import { previewItemFromUrl } from '../item-from-url.service.js'

export function mountPreviewItemFromUrl(router: FeatureRouter): void {
  router.post(
    '/from-url',
    authMiddleware,
    RATE_LIMITS.URL_SCRAPE(),
    zValidator('json', itemsPreviewFromUrlRequestSchema, validationErrorHandler),
    async (context) => jsonResult(context, await previewItemFromUrl(context.req.valid('json'))),
  )
}
