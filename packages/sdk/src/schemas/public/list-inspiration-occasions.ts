import { z } from 'zod'
import { isoDateTimeSchema } from '../_shared/timestamp.js'
import { occasionTypeSummarySchema } from '../occasion-types/list-occasion-types.js'

export const inspirationOccasionSummarySchema = occasionTypeSummarySchema.extend({
  intro: z.string().nullable(),
  listCount: z.number().int().nonnegative(),
  updatedAt: isoDateTimeSchema.nullable(),
})

export type InspirationOccasionSummaryInput = z.input<typeof inspirationOccasionSummarySchema>
export type InspirationOccasionSummaryParsed = z.output<typeof inspirationOccasionSummarySchema>

export const inspirationOccasionsListResponseSchema = z.object({
  occasions: z.array(inspirationOccasionSummarySchema),
})

export type InspirationOccasionsListResponseInput = z.input<
  typeof inspirationOccasionsListResponseSchema
>
export type InspirationOccasionsListResponseParsed = z.output<
  typeof inspirationOccasionsListResponseSchema
>
