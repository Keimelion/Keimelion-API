import { z } from 'zod'
import { listDetailSchema } from '../_shared/list-detail.js'
import {
  listDescriptionSchema,
  listEventDateSchema,
  listOccasionTypeIdSchema,
  listPersonalNoteSchema,
  listTitleSchema,
} from '../_shared/list-fields.js'
import { tagNamesSchema } from '../_shared/tag-fields.js'

// JSON contract. The same fields can be sent as multipart/form-data with an `image` file, the cover;
// there, tags are JSON-encoded and an empty occasionTypeId or eventDate clears it.
export const listsUpdateRequestSchema = z.strictObject({
  title: listTitleSchema.optional(),
  description: listDescriptionSchema.optional(),
  occasionTypeId: listOccasionTypeIdSchema.optional(),
  eventDate: listEventDateSchema.optional(),
  personalNote: listPersonalNoteSchema.optional(),
  tags: tagNamesSchema.optional(),
  clearCoverImage: z.boolean().optional(),
})

export type ListsUpdateRequestInput = z.input<typeof listsUpdateRequestSchema>
export type ListsUpdateRequestParsed = z.output<typeof listsUpdateRequestSchema>

export const listsUpdateResponseSchema = z.object({
  list: listDetailSchema,
})

export type ListsUpdateResponseInput = z.input<typeof listsUpdateResponseSchema>
export type ListsUpdateResponseParsed = z.output<typeof listsUpdateResponseSchema>
