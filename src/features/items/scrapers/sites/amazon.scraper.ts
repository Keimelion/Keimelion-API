import { extractAsin } from '../../../affiliate/strategies/amazon.strategy.js'
import { fetchRedirectLocation } from '../../../../shared/utils/public-fetch.js'
import { extractDomainCandidates } from '../../../../shared/utils/host.js'
import { toBlockedScrapeResult } from '../scraper.helpers.js'
import type { ProductScraper, ScrapeResult } from '../scraper.types.js'

const AMAZON_SCRAPER_NAME = 'amazon'
const AMAZON_STOREFRONT_DOMAINS = [
  'amazon.fr',
  'amazon.com',
  'amazon.co.uk',
  'amazon.de',
  'amazon.es',
  'amazon.it',
  'amazon.nl',
  'amazon.com.be',
  'amazon.pl',
  'amazon.se',
  'amazon.ca',
]
const AMAZON_SHORT_LINK_DOMAINS = ['amzn.eu', 'amzn.to', 'a.co']
const MAX_SHORT_LINK_HOPS = 3

// Product pages answer a captcha to any server-side request (the detection is on the client fingerprint),
// so they are never requested: only the ASIN is read, from the URL or from the redirect Location of a
// short link, and the draft falls back to the hostname. The Product Advertising API will plug in here.
export const amazonScraper: ProductScraper = {
  name: AMAZON_SCRAPER_NAME,
  domains: [...AMAZON_STOREFRONT_DOMAINS, ...AMAZON_SHORT_LINK_DOMAINS],
  scrape: scrapeAmazonProduct,
}

async function scrapeAmazonProduct(url: URL, signal: AbortSignal): Promise<ScrapeResult> {
  return toBlockedScrapeResult(await resolveAsin(url, signal))
}

async function resolveAsin(url: URL, signal: AbortSignal): Promise<string | null> {
  if (isOnDomains(url, AMAZON_SHORT_LINK_DOMAINS))
    return resolveShortLinkAsin(url, signal, MAX_SHORT_LINK_HOPS)
  return isOnDomains(url, AMAZON_STOREFRONT_DOMAINS) ? extractAsin(url) : null
}

// Reads one redirect Location per hop and never requests the Amazon page it points to.
async function resolveShortLinkAsin(
  url: URL,
  signal: AbortSignal,
  remainingHops: number,
): Promise<string | null> {
  if (remainingHops === 0) return null
  const target = await fetchRedirectLocation(url, { signal })
  if (target === null) return null
  if (isOnDomains(target, AMAZON_SHORT_LINK_DOMAINS))
    return resolveShortLinkAsin(target, signal, remainingHops - 1)
  return isOnDomains(target, AMAZON_STOREFRONT_DOMAINS) ? extractAsin(target) : null
}

function isOnDomains(url: URL, domains: readonly string[]): boolean {
  return extractDomainCandidates(url.href).some((domain) => domains.includes(domain))
}
