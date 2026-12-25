import { z } from 'zod'
import { catalogSlugSchema } from '../_shared/catalog-slug.js'
import { supportedCurrencyEnum } from '../_shared/currency.js'
import { DEFAULT_SOURCE_CURRENCY, itemSourcePriceSchema } from '../_shared/item-source-fields.js'
import { ITEM_PRICE_RANGE_REVERSED_MESSAGE } from '../_shared/messages.js'
import { paginatedResponseSchema, paginationQuerySchema } from '../_shared/pagination.js'
import { shopHostnameSchema } from '../_shared/shop-hostname.js'
import { createSlugSchema } from '../_shared/slug.js'
import { sortQuerySchema } from '../_shared/sort.js'
import { MAX_TAG_SLUG_LENGTH } from '../_shared/tag-fields.js'
import { catalogItemDetailSchema } from './catalog-item.js'

export const MAX_ITEM_SEARCH_QUERY_LENGTH = 100

export const ITEM_SORT_FIELDS = ['trending'] as const

const itemSearchQuerySchema = z
  .string()
  .trim()
  .max(
    MAX_ITEM_SEARCH_QUERY_LENGTH,
    `query must contain at most ${String(MAX_ITEM_SEARCH_QUERY_LENGTH)} characters`,
  )
  .transform((value) => (value === '' ? undefined : value))

const itemCategoryFilterSchema = z.union([z.guid().toLowerCase(), catalogSlugSchema], {
  error: 'category must be a category id or a category slug',
})

const MIN_TAG_SLUG_LENGTH = 1

const tagSlugSchema = createSlugSchema({
  min: MIN_TAG_SLUG_LENGTH,
  max: MAX_TAG_SLUG_LENGTH,
  example: 'board-games',
})

const itemTagFilterSchema = z.union([z.guid().toLowerCase(), tagSlugSchema], {
  error: 'tag must be a tag id or a tag slug',
})

// minPrice / maxPrice bound (inclusive) the price of the item's cheapest source, converted to `currency`.
export const itemsListQuerySchema = paginationQuerySchema
  .extend({
    query: itemSearchQuerySchema.optional(),
    category: itemCategoryFilterSchema.optional(),
    tag: itemTagFilterSchema.optional(),
    shop: shopHostnameSchema.optional(),
    minPrice: itemSourcePriceSchema.optional(),
    maxPrice: itemSourcePriceSchema.optional(),
    currency: supportedCurrencyEnum.default(DEFAULT_SOURCE_CURRENCY),
    sort: sortQuerySchema(ITEM_SORT_FIELDS),
  })
  .refine(
    ({ minPrice, maxPrice }) =>
      minPrice === undefined || maxPrice === undefined || Number(minPrice) <= Number(maxPrice),
    { error: ITEM_PRICE_RANGE_REVERSED_MESSAGE, path: ['minPrice'] },
  )

export type ItemsListQueryInput = z.input<typeof itemsListQuerySchema>
export type ItemsListQueryParsed = z.output<typeof itemsListQuerySchema>

export const itemsListResponseSchema = paginatedResponseSchema(catalogItemDetailSchema)

export type ItemsListResponseInput = z.input<typeof itemsListResponseSchema>
export type ItemsListResponseParsed = z.output<typeof itemsListResponseSchema>
