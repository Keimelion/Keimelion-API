import { z } from 'zod'
import { imageDetailSchema } from '../_shared/image-detail.js'
import { listLanguageSchema } from '../_shared/list-fields.js'
import { isoDateTimeSchema } from '../_shared/timestamp.js'
import { occasionTypeSummarySchema } from '../occasion-types/list-occasion-types.js'
import { publicUserSummarySchema } from './get-public-list.js'

export const inspirationListSummarySchema = z.object({
  id: z.guid(),
  slug: z.string(),
  title: z.string(),
  description: z.string().nullable(),
  personalNote: z.string().nullable(),
  language: listLanguageSchema,
  creator: publicUserSummarySchema.nullable(),
  occasionType: occasionTypeSummarySchema.nullable(),
  itemCount: z.number().int().nonnegative(),
  cover: imageDetailSchema.nullable(),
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
