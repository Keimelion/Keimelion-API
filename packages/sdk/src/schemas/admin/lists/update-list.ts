import { z } from 'zod'
import {
  listDescriptionSchema,
  listEventDateSchema,
  listLanguageSchema,
  listOccasionTypeIdSchema,
  listPersonalNoteSchema,
  listTitleSchema,
} from '../../_shared/list-fields.js'
import { tagNamesSchema } from '../../_shared/tag-fields.js'
import { adminListDetailSchema } from './admin-list-detail.js'

export const adminListsUpdateRequestSchema = z.strictObject({
  title: listTitleSchema.optional(),
  description: listDescriptionSchema.optional(),
  occasionTypeId: listOccasionTypeIdSchema.optional(),
  eventDate: listEventDateSchema.optional(),
  personalNote: listPersonalNoteSchema.optional(),
  isInspiration: z.boolean().optional(),
  language: listLanguageSchema.optional(),
  tags: tagNamesSchema.optional(),
})

export type AdminListsUpdateRequestInput = z.input<typeof adminListsUpdateRequestSchema>
export type AdminListsUpdateRequestParsed = z.output<typeof adminListsUpdateRequestSchema>

export const adminListsUpdateResponseSchema = z.object({
  list: adminListDetailSchema,
})

export type AdminListsUpdateResponseInput = z.input<typeof adminListsUpdateResponseSchema>
export type AdminListsUpdateResponseParsed = z.output<typeof adminListsUpdateResponseSchema>
