import {
  EMPTY_PRODUCT,
  fetchHtml,
  parseJsonLdProduct,
  parseMetaTags,
  parseTitleTag,
  resolveHttpsUrl,
  toScrapeResult,
} from './scraper.helpers.js'
import type { FetchedHtml, MetaTags } from './scraper.helpers.js'
import type { ProductScraper, ScrapedProduct, ScrapeResult } from './scraper.types.js'

type ScrapedOffer = Pick<ScrapedProduct, 'priceAmount' | 'priceCurrency'>

const GENERIC_SCRAPER_NAME = 'generic'
const GENERIC_HEADERS: Readonly<Record<string, string>> = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'Accept-Language': 'fr-FR,fr;q=0.9,en;q=0.8',
}
const NO_OFFER: ScrapedOffer = { priceAmount: null, priceCurrency: null }

// Any shop without a dedicated scraper: Open Graph first, then the JSON-LD Product, then the twitter:*
// tags and the <title>. Image URLs are returned as absolute https URLs, never downloaded here.
export const genericScraper: ProductScraper = {
  name: GENERIC_SCRAPER_NAME,
  domains: [],
  scrape: scrapeGenericProduct,
}

async function scrapeGenericProduct(url: URL, signal: AbortSignal): Promise<ScrapeResult> {
  const page = await fetchHtml(url, { headers: GENERIC_HEADERS, signal })
  if (page === null) return toScrapeResult(EMPTY_PRODUCT)
  return toScrapeResult(readProduct(page))
}

function readProduct(page: FetchedHtml): ScrapedProduct {
  const tags = parseMetaTags(page.html)
  const jsonLd = parseJsonLdProduct(page.html) ?? EMPTY_PRODUCT
  const offer = pickOffer([
    readMetaOffer(tags, 'og:price'),
    readMetaOffer(tags, 'product:price'),
    { priceAmount: jsonLd.priceAmount, priceCurrency: jsonLd.priceCurrency },
  ])
  return {
    title:
      tags.get('og:title') ?? jsonLd.title ?? tags.get('twitter:title') ?? parseTitleTag(page.html),
    ...offer,
    imageUrl: pickHttpsUrl(
      [
        tags.get('og:image:secure_url'),
        tags.get('og:image'),
        jsonLd.imageUrl,
        tags.get('twitter:image'),
        tags.get('twitter:image:src'),
      ],
      page.url,
    ),
  }
}

function readMetaOffer(tags: MetaTags, prefix: string): ScrapedOffer {
  return {
    priceAmount: tags.get(`${prefix}:amount`) ?? null,
    priceCurrency: tags.get(`${prefix}:currency`) ?? null,
  }
}

// Amount and currency are taken from the same source so a price is never paired with another source's
// currency; a lone amount is kept only when no source has both.
function pickOffer(offers: ScrapedOffer[]): ScrapedOffer {
  return (
    offers.find((offer) => offer.priceAmount !== null && offer.priceCurrency !== null) ??
    offers.find((offer) => offer.priceAmount !== null) ??
    NO_OFFER
  )
}

function pickHttpsUrl(candidates: (string | null | undefined)[], base: URL): string | null {
  return (
    candidates
      .map((candidate) => resolveHttpsUrl(candidate ?? null, base))
      .find((url) => url !== null) ?? null
  )
}
