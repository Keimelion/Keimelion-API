import { HttpStatus } from '@keimelion/sdk/enums'
import {
  DEFAULT_SOURCE_CURRENCY,
  itemImageUrlSchema,
  itemSourcePriceSchema,
  MAX_ITEM_NAME_LENGTH,
  supportedCurrencyEnum,
} from '@keimelion/sdk/schemas'
import type {
  ItemsPreviewFromUrlRequestParsed,
  ItemsPreviewFromUrlResponseParsed,
  ListsAddProductRequestParsed,
  SupportedCurrencyParsed,
} from '@keimelion/sdk/schemas'
import { scrapeProductPage } from '../../shared/utils/og-scraper.js'
import type { ScrapedProductPage } from '../../shared/utils/og-scraper.js'
import type { ServiceResult } from '../../shared/types/service.js'
import type { ItemSourceWithShopAndItem } from '../../shared/types/item.js'
import { buildImageUrls } from '../uploads/images.mapper.js'
import { lookupSourceUrl } from '../../shared/db/source-urls.js'

export type ItemDraftResult = ServiceResult<ItemsPreviewFromUrlResponseParsed>

interface ScrapedOffer {
  price: string
  currency: SupportedCurrencyParsed
}

const WHITESPACE_REGEX = /\s+/g
const WWW_PREFIX_REGEX = /^www\./
const PRICE_SPACE_REGEX = /\s/g
const DECIMAL_COMMA_PRICE_REGEX = /^(?:\d{1,3}(?:\.\d{3})+|\d+),\d{1,2}$/
const THOUSANDS_COMMA_PRICE_REGEX = /^\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?$/
const DOT_REGEX = /\./g
const COMMA_REGEX = /,/g

// Read only: nothing is written. The draft is a valid add-product request the client edits, then sends
// to POST /v1/lists/:id/items, which creates the item (and downloads imageUrl) exactly as before.
export async function previewItemFromUrl(
  request: ItemsPreviewFromUrlRequestParsed,
): Promise<ItemDraftResult> {
  const { urlHolder } = await lookupSourceUrl(request.sourceUrl)
  const draft =
    urlHolder === null
      ? buildScrapedProduct(request.sourceUrl, await scrapeProductPage(new URL(request.sourceUrl)))
      : buildKnownProduct(request.sourceUrl, urlHolder)
  return { data: { draft }, httpStatus: HttpStatus.OK }
}

function buildKnownProduct(
  sourceUrl: string,
  urlHolder: ItemSourceWithShopAndItem,
): ListsAddProductRequestParsed {
  const { item } = urlHolder
  const price = itemSourcePriceSchema.safeParse(urlHolder.price)
  const currency = supportedCurrencyEnum.safeParse(urlHolder.currency)
  return {
    name: item.name,
    sourceUrl,
    ...(price.success ? { price: price.data } : {}),
    currency: currency.success ? currency.data : DEFAULT_SOURCE_CURRENCY,
    ...keepDraftImageUrl(item.image === null ? null : buildImageUrls(item.image.fileKey).lg),
  }
}

function buildScrapedProduct(
  sourceUrl: string,
  page: ScrapedProductPage,
): ListsAddProductRequestParsed {
  const offer = parseScrapedOffer(page)
  return {
    name: resolveScrapedName(page.title, sourceUrl),
    sourceUrl,
    ...(offer === null ? {} : { price: offer.price }),
    currency: offer?.currency ?? DEFAULT_SOURCE_CURRENCY,
    ...keepDraftImageUrl(page.imageUrl),
  }
}

// The draft must parse as an add-product request: an image URL that is not https or is too long is
// left out rather than failing the whole preview.
function keepDraftImageUrl(imageUrl: string | null): { imageUrl?: string } {
  if (imageUrl === null) return {}
  const parsed = itemImageUrlSchema.safeParse(imageUrl)
  return parsed.success ? { imageUrl: parsed.data } : {}
}

function resolveScrapedName(title: string | null, sourceUrl: string): string {
  const name = title?.replace(WHITESPACE_REGEX, ' ').trim() ?? ''
  return Array.from(name === '' ? new URL(sourceUrl).hostname.replace(WWW_PREFIX_REGEX, '') : name)
    .slice(0, MAX_ITEM_NAME_LENGTH)
    .join('')
}

function parseScrapedOffer(page: ScrapedProductPage): ScrapedOffer | null {
  if (page.priceAmount === null || page.priceCurrency === null) return null
  const price = itemSourcePriceSchema.safeParse(normalizeScrapedPrice(page.priceAmount))
  const currency = supportedCurrencyEnum.safeParse(page.priceCurrency.trim().toUpperCase())
  if (!price.success || !currency.success) return null
  return { price: price.data, currency: currency.data }
}

// Accepts the usual shop spellings: 1299.99, 1 299,99, 1.299,99, 1,299.99. Anything else is left as is
// and rejected by itemSourcePriceSchema, which drops the price rather than guessing.
function normalizeScrapedPrice(amount: string): string {
  const compact = amount.replace(PRICE_SPACE_REGEX, '')
  if (DECIMAL_COMMA_PRICE_REGEX.test(compact))
    return compact.replace(DOT_REGEX, '').replace(',', '.')
  if (THOUSANDS_COMMA_PRICE_REGEX.test(compact)) return compact.replace(COMMA_REGEX, '')
  return compact
}
