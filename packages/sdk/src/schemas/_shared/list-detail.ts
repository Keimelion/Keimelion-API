import { z } from 'zod'
import { LIST_VISIBILITY_VALUES } from '../../enums/list-visibility.js'
import { imageDetailSchema } from './image-detail.js'
import { listLanguageSchema } from './list-fields.js'
import { collaboratorSummarySchema, listMemberSummarySchema } from './list-member.js'
import { tagSummarySchema } from './tag-summary.js'
import { isoDateSchema, isoDateTimeSchema } from './timestamp.js'

export const listDetailSchema = z.object({
  id: z.guid(),
  title: z.string(),
  slug: z.string(),
  description: z.string().nullable(),
  visibility: z.enum(LIST_VISIBILITY_VALUES),
  occasionTypeId: z.guid().nullable(),
  eventDate: isoDateSchema.nullable(),
  personalNote: z.string().nullable(),
  // The cover chosen for the list, null when none was: `cover` of the inspiration summary falls back
  // to the photo of a gift, this field never does.
  coverImage: imageDetailSchema.nullable(),
  isInspiration: z.boolean(),
  language: listLanguageSchema.nullable(),
  owner: listMemberSummarySchema.nullable(),
  collaborators: z.array(collaboratorSummarySchema),
  tags: z.array(tagSummarySchema),
  createdAt: isoDateTimeSchema,
  updatedAt: isoDateTimeSchema,
})

export type ListDetailInput = z.input<typeof listDetailSchema>
export type ListDetailParsed = z.output<typeof listDetailSchema>
