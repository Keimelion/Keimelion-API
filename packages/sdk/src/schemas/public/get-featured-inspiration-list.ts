import { z } from 'zod'
import { inspirationListSummarySchema } from './list-inspiration-lists.js'

export const inspirationListsGetFeaturedResponseSchema = z.object({
  list: inspirationListSummarySchema.nullable(),
})

export type InspirationListsGetFeaturedResponseInput = z.input<
  typeof inspirationListsGetFeaturedResponseSchema
>
export type InspirationListsGetFeaturedResponseParsed = z.output<
  typeof inspirationListsGetFeaturedResponseSchema
>
