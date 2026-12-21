import { z } from 'zod'
import { catalogSlugSchema } from '../_shared/catalog-slug.js'
import { paginatedResponseSchema, paginationQuerySchema } from '../_shared/pagination.js'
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

export const itemsListQuerySchema = paginationQuerySchema.extend({
  query: itemSearchQuerySchema.optional(),
  category: itemCategoryFilterSchema.optional(),
  tag: itemTagFilterSchema.optional(),
  sort: sortQuerySchema(ITEM_SORT_FIELDS),
})

export type ItemsListQueryInput = z.input<typeof itemsListQuerySchema>
export type ItemsListQueryParsed = z.output<typeof itemsListQuerySchema>

export const itemsListResponseSchema = paginatedResponseSchema(catalogItemDetailSchema)

export type ItemsListResponseInput = z.input<typeof itemsListResponseSchema>
export type ItemsListResponseParsed = z.output<typeof itemsListResponseSchema>
