import { getLocale } from '../../../shared/middlewares/resolve-locale.js'
import { RATE_LIMITS } from '../../../shared/utils/rate-limiter.js'
import { jsonResult } from '../../../shared/utils/response.js'
import { getFeaturedInspirationList } from '../public-inspiration-lists.service.js'
import type { FeatureRouter } from '../../../shared/types/app.js'

export function mountGetFeaturedInspirationList(router: FeatureRouter): void {
  router.get('/inspiration-lists/featured', RATE_LIMITS.PUBLIC(), async (context) => {
    const locale = getLocale(context)
    return jsonResult(context, await getFeaturedInspirationList(locale))
  })
}
