import {
  DEFAULT_SOURCE_CURRENCY,
  itemSourcePriceSchema,
  MAX_ITEM_NAME_LENGTH,
  supportedCurrencyEnum,
} from '@keimelion/sdk/schemas'
import type {
  ListsAddItemFromUrlRequestParsed,
  ListsAddProductRequestParsed,
  SupportedCurrencyParsed,
} from '@keimelion/sdk/schemas'
import { scrapeProductPage } from '../../shared/utils/og-scraper.js'
import type { ScrapedProductPage } from '../../shared/utils/og-scraper.js'
import { isSupportedImage } from '../uploads/image.pipeline.js'
import { addProductAtSourceUrl, linkUrlHolderItem, lookupSourceUrl } from './add-item.service.js'
import type { AddItemResult } from './add-item.service.js'

export interface AddItemFromUrlInput {
  listId: string
  userId: string
  request: ListsAddItemFromUrlRequestParsed
}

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

export async function addItemFromUrl(input: AddItemFromUrlInput): Promise<AddItemResult> {
  const { listId, userId, request } = input
  const { sourceUrl, urlHolder } = await lookupSourceUrl(request.sourceUrl)
  if (urlHolder !== null) {
    const byId = { itemId: urlHolder.itemId, sourceUrl: request.sourceUrl }
    return linkUrlHolderItem(
      { listId, userId, request: byId, imageBuffer: null },
      sourceUrl,
      urlHolder,
    )
  }

  const page = await scrapeProductPage(new URL(request.sourceUrl))
  return addProductAtSourceUrl(
    {
      listId,
      userId,
      request: buildScrapedProduct(request.sourceUrl, page),
      imageBuffer: await keepSupportedImage(page.image),
    },
    sourceUrl,
  )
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
  }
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

async function keepSupportedImage(image: Buffer | null): Promise<Buffer | null> {
  if (image === null) return null
  return (await isSupportedImage(image)) ? image : null
}
