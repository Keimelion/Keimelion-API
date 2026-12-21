import { z } from 'zod'
import { publicListItemDetailSchema, publicUserSummarySchema } from '../public/get-public-list.js'

// A list item as its owner and editors see it: the public shape plus the member who added it
// (null for items added before this was tracked, or once that account is gone).
export const contributorListItemDetailSchema = publicListItemDetailSchema.extend({
  addedBy: publicUserSummarySchema.nullable(),
})

export type ContributorListItemDetailInput = z.input<typeof contributorListItemDetailSchema>
export type ContributorListItemDetailParsed = z.output<typeof contributorListItemDetailSchema>

// Every item of the list, ordered by sortOrder (nulls last) then createdAt.
export const listsGetItemsResponseSchema = z.object({
  items: z.array(contributorListItemDetailSchema),
})

export type ListsGetItemsResponseInput = z.input<typeof listsGetItemsResponseSchema>
export type ListsGetItemsResponseParsed = z.output<typeof listsGetItemsResponseSchema>
