import { zValidator } from '@hono/zod-validator'
import { inspirationListsListQuerySchema } from '@keimelion/sdk/schemas'
import { getLocale } from '../../../shared/middlewares/resolve-locale.js'
import { RATE_LIMITS } from '../../../shared/utils/rate-limiter.js'
import { jsonResult } from '../../../shared/utils/response.js'
import { validationErrorHandler } from '../../../shared/utils/validation.js'
import { listInspirationLists } from '../public-inspiration-lists.service.js'
import type { FeatureRouter } from '../../../shared/types/app.js'

export function mountListInspirationLists(router: FeatureRouter): void {
  router.get(
    '/inspiration-lists',
    RATE_LIMITS.PUBLIC(),
    zValidator('query', inspirationListsListQuerySchema, validationErrorHandler),
    async (context) => {
      const query = context.req.valid('query')
      const locale = getLocale(context)
      return jsonResult(context, await listInspirationLists(query, locale))
    },
  )
}
