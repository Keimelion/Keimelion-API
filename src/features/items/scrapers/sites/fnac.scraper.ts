import {
  EMPTY_PRODUCT,
  fetchHtml,
  parseJsonLdProduct,
  resolveHttpsUrl,
  toScrapeResult,
} from '../scraper.helpers.js'
import type { ProductScraper, ScrapeResult } from '../scraper.types.js'

const FNAC_SCRAPER_NAME = 'fnac'
const FNAC_DOMAINS = ['fnac.com']
// DataDome answers 403 to a bot User-Agent; a browser-like request gets the full product page.
const FNAC_HEADERS: Readonly<Record<string, string>> = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'Accept-Language': 'fr-FR,fr;q=0.9,en;q=0.8',
}

// Fnac product pages carry no Open Graph tags: name, image and price are only in the JSON-LD Product.
export const fnacScraper: ProductScraper = {
  name: FNAC_SCRAPER_NAME,
  domains: FNAC_DOMAINS,
  scrape: scrapeFnacProduct,
}

async function scrapeFnacProduct(url: URL, signal: AbortSignal): Promise<ScrapeResult> {
  const page = await fetchHtml(url, { headers: FNAC_HEADERS, signal })
  if (page === null) return toScrapeResult(EMPTY_PRODUCT)
  const product = parseJsonLdProduct(page.html) ?? EMPTY_PRODUCT
  return toScrapeResult({ ...product, imageUrl: resolveHttpsUrl(product.imageUrl, page.url) })
}
