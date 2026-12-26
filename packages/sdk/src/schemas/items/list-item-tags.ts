import { z } from 'zod'
import { tagSummarySchema } from '../_shared/tag-summary.js'

export const MAX_CATALOG_TAGS = 30

// The tags used by catalog items, most used first: the choices of the browse tag filter.
export const itemsListTagsResponseSchema = z.object({
  tags: z.array(tagSummarySchema).max(MAX_CATALOG_TAGS),
})

export type ItemsListTagsResponseInput = z.input<typeof itemsListTagsResponseSchema>
export type ItemsListTagsResponseParsed = z.output<typeof itemsListTagsResponseSchema>
