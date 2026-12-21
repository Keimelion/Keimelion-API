import { z } from 'zod'
import { listDetailSchema } from '../_shared/list-detail.js'
import { listTitleSchema } from '../_shared/list-fields.js'

// Any list the caller can edit (owner or editor), or a public inspiration list. The copy is a new private
// list owned by the caller, without event date, reservations, contributions, members, invites or share slug.
// Without a title, the API keeps the source title: with a localized "(copy)" suffix for the caller's lists.
export const listsDuplicateRequestSchema = z.strictObject({
  title: listTitleSchema.optional(),
})

export type ListsDuplicateRequestInput = z.input<typeof listsDuplicateRequestSchema>
export type ListsDuplicateRequestParsed = z.output<typeof listsDuplicateRequestSchema>

export const listsDuplicateResponseSchema = z.object({
  list: listDetailSchema,
})

export type ListsDuplicateResponseInput = z.input<typeof listsDuplicateResponseSchema>
export type ListsDuplicateResponseParsed = z.output<typeof listsDuplicateResponseSchema>
