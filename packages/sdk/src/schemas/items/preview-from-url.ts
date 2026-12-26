import { z } from 'zod'
import { itemSourceUrlSchema } from '../_shared/item-source-fields.js'
import { listsAddProductRequestSchema } from '../lists/add-item.js'

// Read only and list-independent: the API scrapes the page (Open Graph title, image and price) and
// answers a draft the client can edit, then send unchanged to POST /v1/lists/:id/items. A URL already
// known as an item source is drafted from that item without scraping; a page that cannot be scraped
// still answers a minimal draft named after the shop host.
export const itemsPreviewFromUrlRequestSchema = z.strictObject({
  sourceUrl: itemSourceUrlSchema,
})

export type ItemsPreviewFromUrlRequestInput = z.input<typeof itemsPreviewFromUrlRequestSchema>
export type ItemsPreviewFromUrlRequestParsed = z.output<typeof itemsPreviewFromUrlRequestSchema>

export const itemsPreviewFromUrlResponseSchema = z.object({
  draft: listsAddProductRequestSchema,
})

export type ItemsPreviewFromUrlResponseInput = z.input<typeof itemsPreviewFromUrlResponseSchema>
export type ItemsPreviewFromUrlResponseParsed = z.output<typeof itemsPreviewFromUrlResponseSchema>
