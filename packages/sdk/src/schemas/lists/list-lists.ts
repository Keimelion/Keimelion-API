import { z } from 'zod'
import { listDetailSchema } from '../_shared/list-detail.js'
import { LIST_SORT_FIELDS } from '../_shared/list-fields.js'
import { paginatedResponseSchema, paginationQuerySchema } from '../_shared/pagination.js'
import { sortQuerySchema } from '../_shared/sort.js'

export const listsListQuerySchema = paginationQuerySchema.extend({
  sort: sortQuerySchema(LIST_SORT_FIELDS),
})

export type ListsListQueryInput = z.input<typeof listsListQuerySchema>
export type ListsListQueryParsed = z.output<typeof listsListQuerySchema>

// A list as GET /lists gives it: its detail and how many items it holds (list items, not the sum of
// their desired quantities), so a list picker shows it without loading every list's items.
export const listsListEntrySchema = listDetailSchema.extend({
  itemCount: z.number().int().nonnegative(),
})

export type ListsListEntryInput = z.input<typeof listsListEntrySchema>
export type ListsListEntryParsed = z.output<typeof listsListEntrySchema>

export const listsListResponseSchema = paginatedResponseSchema(listsListEntrySchema)

export type ListsListResponseInput = z.input<typeof listsListResponseSchema>
export type ListsListResponseParsed = z.output<typeof listsListResponseSchema>
