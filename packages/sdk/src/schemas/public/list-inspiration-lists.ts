import { z } from 'zod'
import { imageDetailSchema } from '../_shared/image-detail.js'
import { priceRangeSchema } from '../_shared/price-range.js'
import { createSlugSchema } from '../_shared/slug.js'
import { tagSummarySchema } from '../_shared/tag-summary.js'
import { isoDateTimeSchema } from '../_shared/timestamp.js'
import { occasionTypeSummarySchema } from '../occasion-types/list-occasion-types.js'

const MIN_OCCASION_SLUG_LENGTH = 2
const MAX_OCCASION_SLUG_LENGTH = 60

export const inspirationListsListQuerySchema = z.object({
  occasion: createSlugSchema({
    min: MIN_OCCASION_SLUG_LENGTH,
    max: MAX_OCCASION_SLUG_LENGTH,
    example: 'birthday',
  }).optional(),
})

export type InspirationListsListQueryInput = z.input<typeof inspirationListsListQuerySchema>
export type InspirationListsListQueryParsed = z.output<typeof inspirationListsListQuerySchema>

export const inspirationListSummarySchema = z.object({
  id: z.guid(),
  slug: z.string(),
  title: z.string(),
  description: z.string().nullable(),
  occasionType: occasionTypeSummarySchema.nullable(),
  itemCount: z.number().int().nonnegative(),
  cover: imageDetailSchema.nullable(),
  priceRange: priceRangeSchema.nullable(),
  tags: z.array(tagSummarySchema),
  createdAt: isoDateTimeSchema,
  updatedAt: isoDateTimeSchema,
})

export type InspirationListSummaryInput = z.input<typeof inspirationListSummarySchema>
export type InspirationListSummaryParsed = z.output<typeof inspirationListSummarySchema>

export const inspirationListsListResponseSchema = z.object({
  lists: z.array(inspirationListSummarySchema),
})

export type InspirationListsListResponseInput = z.input<typeof inspirationListsListResponseSchema>
export type InspirationListsListResponseParsed = z.output<typeof inspirationListsListResponseSchema>
