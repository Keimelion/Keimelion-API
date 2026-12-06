import { jsonResult } from '../../../shared/utils/response.js'
import type { FeatureRouter } from '../../../shared/types/app.js'
import { listCatalogTags } from '../items.service.js'

export function mountListCatalogTags(router: FeatureRouter): void {
  router.get('/tags', async (context) => jsonResult(context, await listCatalogTags()))
}
