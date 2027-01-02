import { z } from 'zod'
import { CATEGORY_IDS_DUPLICATE_MESSAGE } from '../../_shared/messages.js'

export const MIN_REORDER_CATEGORIES = 1
export const MAX_REORDER_CATEGORIES = 1000

// The ids of every child of parentId (every root category when it is null), in the wanted order:
// the API stores sortOrder = position. A parent that gained or lost a child since the client loaded
// it is rejected with CATEGORIES_ORDER_MISMATCH.
export const adminCategoriesReorderRequestSchema = z.strictObject({
  parentId: z.guid().toLowerCase().nullable(),
  categoryIds: z
    .array(z.guid().toLowerCase())
    .min(
      MIN_REORDER_CATEGORIES,
      `categoryIds must contain at least ${String(MIN_REORDER_CATEGORIES)} id`,
    )
    .max(
      MAX_REORDER_CATEGORIES,
      `categoryIds must contain at most ${String(MAX_REORDER_CATEGORIES)} ids`,
    )
    .refine((ids) => new Set(ids).size === ids.length, { error: CATEGORY_IDS_DUPLICATE_MESSAGE }),
})

export type AdminCategoriesReorderRequestInput = z.input<typeof adminCategoriesReorderRequestSchema>
export type AdminCategoriesReorderRequestParsed = z.output<
  typeof adminCategoriesReorderRequestSchema
>
