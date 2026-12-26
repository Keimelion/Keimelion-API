import { z } from 'zod'
import { LIST_VISIBILITY_VALUES } from '../../enums/list-visibility.js'
import { listDetailSchema } from '../_shared/list-detail.js'

// Owner only. A private list is hidden from guests: its public page and new reservations answer
// 404 like an unknown list, while existing guest reservations stay manageable.
export const listsSetVisibilityRequestSchema = z.strictObject({
  visibility: z.enum(LIST_VISIBILITY_VALUES),
})

export type ListsSetVisibilityRequestInput = z.input<typeof listsSetVisibilityRequestSchema>
export type ListsSetVisibilityRequestParsed = z.output<typeof listsSetVisibilityRequestSchema>

export const listsSetVisibilityResponseSchema = z.object({
  list: listDetailSchema,
})

export type ListsSetVisibilityResponseInput = z.input<typeof listsSetVisibilityResponseSchema>
export type ListsSetVisibilityResponseParsed = z.output<typeof listsSetVisibilityResponseSchema>
