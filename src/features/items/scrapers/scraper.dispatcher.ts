import { logger } from '../../../shared/utils/logger.js'
import { extractDomainCandidates } from '../../../shared/utils/host.js'
import { genericScraper } from './generic.scraper.js'
import { EMPTY_PRODUCT, listFoundFields } from './scraper.helpers.js'
import { SITE_SCRAPERS } from './scrapers.registry.js'
import { ScrapeOutcomes } from './scraper.types.js'
import type {
  ProductScraper,
  ScrapedProduct,
  ScrapeOutcome,
  ScrapeResult,
} from './scraper.types.js'

const SCRAPE_TIMEOUT_MS = 8000
const PRODUCT_SCRAPE_EVENT = 'product_scrape'
const FINAL_SITE_OUTCOMES: readonly ScrapeOutcome[] = [ScrapeOutcomes.OK, ScrapeOutcomes.BLOCKED]

const siteScrapersByDomain: ReadonlyMap<string, ProductScraper> = new Map(
  SITE_SCRAPERS.flatMap((scraper) => scraper.domains.map((domain) => [domain, scraper] as const)),
)

// The URL's domain, then each parent domain (www.fnac.com, m.fnac.com -> fnac.com), selects a site
// scraper; any other URL, or a site scraper that finds nothing or fails, goes to the generic scraper.
// One deadline bounds every scraper run for the URL. Never throws.
export async function scrapeProduct(url: URL): Promise<ScrapedProduct> {
  const signal = AbortSignal.timeout(SCRAPE_TIMEOUT_MS)
  const siteScraper = findSiteScraper(url)
  const siteResult = siteScraper === null ? null : await runScraper(siteScraper, url, signal)
  if (siteResult !== null && FINAL_SITE_OUTCOMES.includes(siteResult.outcome))
    return siteResult.product
  return (await runScraper(genericScraper, url, signal)).product
}

function findSiteScraper(url: URL): ProductScraper | null {
  return (
    extractDomainCandidates(url.href)
      .map((domain) => siteScrapersByDomain.get(domain))
      .find((scraper) => scraper !== undefined) ?? null
  )
}

// Only the hostname is logged: paths and query strings may carry tracking parameters.
async function runScraper(
  scraper: ProductScraper,
  url: URL,
  signal: AbortSignal,
): Promise<ScrapeResult> {
  const logContext = { event: PRODUCT_SCRAPE_EVENT, scraper: scraper.name, host: url.hostname }
  try {
    const result = await scraper.scrape(url, signal)
    logger.info({
      ...logContext,
      outcome: result.outcome,
      fields: listFoundFields(result.product),
      shopProductId: result.shopProductId,
    })
    return result
  } catch (error: unknown) {
    logger.warn({ ...logContext, outcome: ScrapeOutcomes.ERROR, fields: [], err: error })
    return { outcome: ScrapeOutcomes.ERROR, product: EMPTY_PRODUCT, shopProductId: null }
  }
}
