import { z } from 'zod'
import { catalogItemDetailSchema } from './catalog-item.js'

export const itemsGetResponseSchema = z.object({
  item: catalogItemDetailSchema,
})

export type ItemsGetResponseInput = z.input<typeof itemsGetResponseSchema>
export type ItemsGetResponseParsed = z.output<typeof itemsGetResponseSchema>
