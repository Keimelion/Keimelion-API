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
import { addItemToList, findItemIdBySourceUrl } from './add-item.service.js'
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

const DECIMAL_COMMA_PRICE_REGEX = /^\d+,\d{1,2}$/
const WHITESPACE_REGEX = /\s+/g

export async function addItemFromUrl(input: AddItemFromUrlInput): Promise<AddItemResult> {
  const { listId, userId, request } = input
  const knownItemId = await findItemIdBySourceUrl(request.sourceUrl)
  if (knownItemId !== null) {
    return addItemToList({
      listId,
      userId,
      request: { itemId: knownItemId, sourceUrl: request.sourceUrl },
      imageBuffer: null,
    })
  }

  const page = await scrapeProductPage(new URL(request.sourceUrl))
  return addItemToList({
    listId,
    userId,
    request: buildScrapedProduct(request.sourceUrl, page),
    imageBuffer: await keepSupportedImage(page.image),
  })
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
  return Array.from(name === '' ? sourceUrl : name)
    .slice(0, MAX_ITEM_NAME_LENGTH)
    .join('')
}

function parseScrapedOffer(page: ScrapedProductPage): ScrapedOffer | null {
  if (page.priceAmount === null || page.priceCurrency === null) return null
  const price = itemSourcePriceSchema.safeParse(normalizeDecimalComma(page.priceAmount.trim()))
  const currency = supportedCurrencyEnum.safeParse(page.priceCurrency.trim().toUpperCase())
  if (!price.success || !currency.success) return null
  return { price: price.data, currency: currency.data }
}

function normalizeDecimalComma(amount: string): string {
  return DECIMAL_COMMA_PRICE_REGEX.test(amount) ? amount.replace(',', '.') : amount
}

async function keepSupportedImage(image: Buffer | null): Promise<Buffer | null> {
  if (image === null) return null
  return (await isSupportedImage(image)) ? image : null
}
