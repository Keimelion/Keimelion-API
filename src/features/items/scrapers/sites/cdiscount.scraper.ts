import { toBlockedScrapeResult } from '../scraper.helpers.js'
import type { ProductScraper, ScrapeResult } from '../scraper.types.js'

const CDISCOUNT_SCRAPER_NAME = 'cdiscount'
const CDISCOUNT_DOMAINS = ['cdiscount.com']

// Every Cdiscount page answers a Cloudflare JS challenge to server-side requests, so none is sent: the
// draft falls back to the hostname at once instead of waiting for the timeout. The affiliate product feed
// will plug in here.
export const cdiscountScraper: ProductScraper = {
  name: CDISCOUNT_SCRAPER_NAME,
  domains: CDISCOUNT_DOMAINS,
  scrape: scrapeCdiscountProduct,
}

function scrapeCdiscountProduct(): Promise<ScrapeResult> {
  return Promise.resolve(toBlockedScrapeResult(null))
}
