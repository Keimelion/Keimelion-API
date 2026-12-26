import { z } from 'zod'
import { LIST_ITEM_IDS_DUPLICATE_MESSAGE } from '../_shared/messages.js'

export const MIN_REORDER_LIST_ITEMS = 1
export const MAX_REORDER_LIST_ITEMS = 1000

// The ids of every item of the list, in the wanted order: the API stores sortOrder = position.
// A list that gained or lost an item since the client loaded it is rejected with
// LIST_ITEMS_ORDER_MISMATCH.
export const listsReorderItemsRequestSchema = z.strictObject({
  listItemIds: z
    .array(z.guid().toLowerCase())
    .min(
      MIN_REORDER_LIST_ITEMS,
      `listItemIds must contain at least ${String(MIN_REORDER_LIST_ITEMS)} id`,
    )
    .max(
      MAX_REORDER_LIST_ITEMS,
      `listItemIds must contain at most ${String(MAX_REORDER_LIST_ITEMS)} ids`,
    )
    .refine((ids) => new Set(ids).size === ids.length, { error: LIST_ITEM_IDS_DUPLICATE_MESSAGE }),
})

export type ListsReorderItemsRequestInput = z.input<typeof listsReorderItemsRequestSchema>
export type ListsReorderItemsRequestParsed = z.output<typeof listsReorderItemsRequestSchema>
