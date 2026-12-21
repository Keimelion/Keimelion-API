import { z } from 'zod'

export const priceRangeSchema = z.object({
  min: z.string(),
  max: z.string(),
  currency: z.string(),
})

export type PriceRangeInput = z.input<typeof priceRangeSchema>
export type PriceRangeParsed = z.output<typeof priceRangeSchema>
