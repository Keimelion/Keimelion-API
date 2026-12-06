import { describe, it, expect, vi, beforeEach } from 'vitest'
import { logger } from '../../../shared/utils/logger.js'
import { scrapeProduct } from './scraper.dispatcher.js'
import type { ScrapedProduct, ScrapeResult } from './scraper.types.js'

const { mockSiteScrape, mockGenericScrape } = vi.hoisted(() => ({
  mockSiteScrape: vi.fn(),
  mockGenericScrape: vi.fn(),
}))

vi.mock('./scrapers.registry.js', () => ({
  SITE_SCRAPERS: [
    { name: 'shop', domains: ['shop.example', 'shop.co.uk'], scrape: mockSiteScrape },
  ],
}))
vi.mock('./generic.scraper.js', () => ({
  genericScraper: { name: 'generic', domains: [], scrape: mockGenericScrape },
}))

const EMPTY_PRODUCT: ScrapedProduct = {
  title: null,
  priceAmount: null,
  priceCurrency: null,
  imageUrl: null,
}
const SITE_PRODUCT = {
  ...EMPTY_PRODUCT,
  title: 'Site title',
  priceAmount: '10',
  priceCurrency: 'EUR',
}
const GENERIC_PRODUCT = { ...EMPTY_PRODUCT, title: 'Generic title' }

function result(outcome: ScrapeResult['outcome'], product = EMPTY_PRODUCT): ScrapeResult {
  return { outcome, product, shopProductId: null }
}

describe('scrapeProduct', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.spyOn(logger, 'info').mockImplementation(() => undefined)
    vi.spyOn(logger, 'warn').mockImplementation(() => undefined)
    mockSiteScrape.mockResolvedValue(result('ok', SITE_PRODUCT))
    mockGenericScrape.mockResolvedValue(result('ok', GENERIC_PRODUCT))
  })

  it.each([
    'https://shop.example/p/42',
    'https://www.shop.example/p/42',
    'https://m.shop.example/p/42',
    'https://WWW.Shop.Example./p/42',
    'https://deep.sub.shop.co.uk/p/42',
  ])('dispatches %s to the site scraper by exact or parent domain', async (url) => {
    expect(await scrapeProduct(new URL(url))).toEqual(SITE_PRODUCT)
    expect(mockSiteScrape).toHaveBeenCalledWith(new URL(url), expect.any(AbortSignal))
    expect(mockGenericScrape).not.toHaveBeenCalled()
  })

  it.each([
    'https://othershop.example/p',
    'https://shop.example.evil.com/p',
    'https://93.184.216.34/p',
  ])('uses the generic scraper for the unknown domain of %s', async (url) => {
    expect(await scrapeProduct(new URL(url))).toEqual(GENERIC_PRODUCT)
    expect(mockSiteScrape).not.toHaveBeenCalled()
    expect(mockGenericScrape).toHaveBeenCalledOnce()
  })

  it('falls back to the generic scraper with the same deadline when the site scraper finds nothing', async () => {
    mockSiteScrape.mockResolvedValueOnce(result('empty'))

    expect(await scrapeProduct(new URL('https://shop.example/p'))).toEqual(GENERIC_PRODUCT)
    const [[, siteSignal]] = mockSiteScrape.mock.calls as [[URL, AbortSignal]]
    expect(mockGenericScrape).toHaveBeenCalledWith(new URL('https://shop.example/p'), siteSignal)
  })

  it('falls back to the generic scraper when the site scraper throws, and never throws itself', async () => {
    mockSiteScrape.mockRejectedValueOnce(new Error('markup changed'))

    expect(await scrapeProduct(new URL('https://shop.example/p'))).toEqual(GENERIC_PRODUCT)
    expect(logger.warn).toHaveBeenCalledWith(
      expect.objectContaining({ scraper: 'shop', host: 'shop.example', outcome: 'error' }),
    )
  })

  it('returns the empty product of a blocked site without trying the generic scraper', async () => {
    mockSiteScrape.mockResolvedValueOnce({ ...result('blocked'), shopProductId: 'B08N5WRWNW' })

    expect(await scrapeProduct(new URL('https://shop.example/dp/B08N5WRWNW'))).toEqual(
      EMPTY_PRODUCT,
    )
    expect(mockGenericScrape).not.toHaveBeenCalled()
  })

  it('returns an empty product when the generic scraper throws too', async () => {
    mockSiteScrape.mockRejectedValueOnce(new Error('boom'))
    mockGenericScrape.mockRejectedValueOnce(new Error('boom'))

    expect(await scrapeProduct(new URL('https://shop.example/p'))).toEqual(EMPTY_PRODUCT)
    expect(logger.warn).toHaveBeenCalledTimes(2)
  })

  it('logs one line per scraper run with its name, the hostname only, the outcome and the fields found', async () => {
    mockSiteScrape.mockResolvedValueOnce({ ...result('blocked'), shopProductId: 'B08N5WRWNW' })

    await scrapeProduct(new URL('https://www.shop.example/p/42?utm_source=news&tag=x-21'))

    expect(logger.info).toHaveBeenCalledOnce()
    expect(logger.info).toHaveBeenCalledWith({
      event: 'product_scrape',
      scraper: 'shop',
      host: 'www.shop.example',
      outcome: 'blocked',
      fields: [],
      shopProductId: 'B08N5WRWNW',
    })
  })

  it('logs both runs on a fallback', async () => {
    mockSiteScrape.mockResolvedValueOnce(result('empty'))

    await scrapeProduct(new URL('https://shop.example/p'))

    expect(vi.mocked(logger.info).mock.calls).toEqual([
      [expect.objectContaining({ scraper: 'shop', outcome: 'empty', fields: [] })],
      [expect.objectContaining({ scraper: 'generic', outcome: 'ok', fields: ['title'] })],
    ])
  })
})
