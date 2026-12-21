import { z } from 'zod'
import { SupportedCurrencies, type SupportedCurrency } from '../../enums/currency.js'
import { httpsUrlSchema } from './url.js'

export const MAX_SOURCE_URL_LENGTH = 2048
export const DEFAULT_SOURCE_CURRENCY: SupportedCurrency = SupportedCurrencies.EUR

const PRICE_REGEX = /^\d{1,8}(\.\d{1,2})?$/
const PRICE_SPACE_REGEX = /\s/g
const DECIMAL_COMMA_PRICE_REGEX = /^(?:\d{1,3}(?:\.\d{3})+|\d+),\d{1,2}$/
const THOUSANDS_COMMA_PRICE_REGEX = /^\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?$/
const DOT_REGEX = /\./g
const COMMA_REGEX = /,/g

export const itemSourceUrlSchema = httpsUrlSchema('sourceUrl', MAX_SOURCE_URL_LENGTH)

export const itemImageUrlSchema = httpsUrlSchema('imageUrl', MAX_SOURCE_URL_LENGTH)

export type ItemImageUrlInput = z.input<typeof itemImageUrlSchema>
export type ItemImageUrlParsed = z.output<typeof itemImageUrlSchema>

export type ItemSourceUrlInput = z.input<typeof itemSourceUrlSchema>
export type ItemSourceUrlParsed = z.output<typeof itemSourceUrlSchema>

export const itemSourcePriceSchema = z
  .string()
  .regex(
    PRICE_REGEX,
    'price must be a decimal with up to 8 digits before the dot and 2 after (e.g. 19.99)',
  )

export type ItemSourcePriceInput = z.input<typeof itemSourcePriceSchema>
export type ItemSourcePriceParsed = z.output<typeof itemSourcePriceSchema>

// A price as shops write it (1299.99, 1 299,99, 1.299,99, 1,299.99), read from a product page, into the
// itemSourcePriceSchema format. Any other spelling (1.299 is ambiguous) fails rather than guessing.
export const scrapedPriceSchema = z
  .string()
  .transform(normalizeScrapedPrice)
  .pipe(itemSourcePriceSchema)

export type ScrapedPriceInput = z.input<typeof scrapedPriceSchema>
export type ScrapedPriceParsed = z.output<typeof scrapedPriceSchema>

function normalizeScrapedPrice(amount: string): string {
  const compact = amount.replace(PRICE_SPACE_REGEX, '')
  if (DECIMAL_COMMA_PRICE_REGEX.test(compact))
    return compact.replace(DOT_REGEX, '').replace(',', '.')
  if (THOUSANDS_COMMA_PRICE_REGEX.test(compact)) return compact.replace(COMMA_REGEX, '')
  return compact
}
