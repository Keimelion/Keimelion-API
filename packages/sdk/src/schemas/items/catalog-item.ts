import { z } from 'zod'
import { itemWithSourcesDetailSchema } from '../_shared/item-detail.js'

// inMyListIds: the caller's lists (owner or editor) that already hold the item; empty for a guest.
// trendingScore: weighted count of recent reservations and list adds; 0 without recent activity.
export const catalogItemDetailSchema = itemWithSourcesDetailSchema.extend({
  inMyListIds: z.array(z.guid()),
  trendingScore: z.number().int().nonnegative(),
})

export type CatalogItemDetailInput = z.input<typeof catalogItemDetailSchema>
export type CatalogItemDetailParsed = z.output<typeof catalogItemDetailSchema>
