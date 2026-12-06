import { amazonScraper } from './sites/amazon.scraper.js'
import { cdiscountScraper } from './sites/cdiscount.scraper.js'
import { fnacScraper } from './sites/fnac.scraper.js'
import type { ProductScraper } from './scraper.types.js'

// Hand-maintained: a new site scraper is registered here. A URL whose domain is not listed by any of
// them goes to the generic scraper.
export const SITE_SCRAPERS: readonly ProductScraper[] = [
  amazonScraper,
  cdiscountScraper,
  fnacScraper,
]
