import { findItemSourceBySourceUrl } from '../../db/entities/item-sources/item-sources.repository.js'
import { buildSourceUrlFields } from '../../features/affiliate/affiliate.service.js'
import type { SubmittedSourceUrlFields } from '../../features/affiliate/affiliate.service.js'
import type { Shop } from '../../db/entities/shops/shops.schema.js'
import type { ItemSourceWithShopAndItem } from '../types/item.js'
import { resolveSourceShop } from './source-shops.js'

export interface ResolvedSourceUrl {
  shop: Shop | null
  urlFields: SubmittedSourceUrlFields
}

export interface SourceUrlLookup {
  sourceUrl: ResolvedSourceUrl
  urlHolder: ItemSourceWithShopAndItem | null
}

// The submitted URL normalized with the strategy of the shop it belongs to (when one matches its domain).
export async function resolveSubmittedUrl(submittedUrl: string): Promise<ResolvedSourceUrl> {
  const shop = await resolveSourceShop({ shopId: null, sourceUrl: submittedUrl })
  return { shop, urlFields: buildSourceUrlFields(submittedUrl, shop?.slug ?? null) }
}

export async function lookupSourceUrl(submittedUrl: string): Promise<SourceUrlLookup> {
  const sourceUrl = await resolveSubmittedUrl(submittedUrl)
  return {
    sourceUrl,
    urlHolder: (await findItemSourceBySourceUrl(sourceUrl.urlFields.sourceUrl)) ?? null,
  }
}
