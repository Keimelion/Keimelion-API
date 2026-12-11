import { zValidator } from '@hono/zod-validator'
import { getLocale } from '../../../shared/middlewares/resolve-locale.js'
import { listSlugParamSchema } from '../../../shared/schemas/params.js'
import { RATE_LIMITS } from '../../../shared/utils/rate-limiter.js'
import { jsonResult } from '../../../shared/utils/response.js'
import { validationErrorHandler } from '../../../shared/utils/validation.js'
import { getPublicListBySlug } from '../public-lists.service.js'
import type { FeatureRouter } from '../../../shared/types/app.js'

export function mountGetPublicListBySlug(router: FeatureRouter): void {
  router.get(
    '/lists/:slug',
    RATE_LIMITS.PUBLIC(),
    zValidator('param', listSlugParamSchema, validationErrorHandler),
    async (context) => {
      const { slug } = context.req.valid('param')
      const locale = getLocale(context)
      return jsonResult(context, await getPublicListBySlug(slug, locale))
    },
  )
}
