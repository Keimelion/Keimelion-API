export interface ScrapedProduct {
  title: string | null
  priceAmount: string | null
  priceCurrency: string | null
  imageUrl: string | null
}

export const ScrapeOutcomes = {
  OK: 'ok',
  BLOCKED: 'blocked',
  EMPTY: 'empty',
  ERROR: 'error',
} as const

export type ScrapeOutcome = (typeof ScrapeOutcomes)[keyof typeof ScrapeOutcomes]

// blocked: the shop refuses automated requests, so the generic fallback is skipped (it would hit the same
// wall). error is set by the dispatcher only, when a scraper throws.
export interface ScrapeResult {
  outcome: ScrapeOutcome
  product: ScrapedProduct
  shopProductId: string | null
}

// A scraper does not have to read HTML: it may call a shop API behind the same interface. signal carries
// the deadline shared by every scraper run for one URL.
export interface ProductScraper {
  name: string
  domains: readonly string[]
  scrape: (url: URL, signal: AbortSignal) => Promise<ScrapeResult>
}
