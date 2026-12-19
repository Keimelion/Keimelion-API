import { getLocale } from '../../../shared/middlewares/resolve-locale.js'
import { RATE_LIMITS } from '../../../shared/utils/rate-limiter.js'
import { jsonResult } from '../../../shared/utils/response.js'
import { listInspirationLists } from '../public-inspiration-lists.service.js'
import type { FeatureRouter } from '../../../shared/types/app.js'

export function mountListInspirationLists(router: FeatureRouter): void {
  router.get('/inspiration-lists', RATE_LIMITS.PUBLIC(), async (context) => {
    const locale = getLocale(context)
    return jsonResult(context, await listInspirationLists(locale))
  })
}
