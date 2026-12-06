import { describe, it, expect, vi, beforeEach } from 'vitest'
import type * as Undici from 'undici'
import { logger } from '../../../../shared/utils/logger.js'
import { amazonScraper } from './amazon.scraper.js'

const { mockFetch } = vi.hoisted(() => ({ mockFetch: vi.fn() }))

vi.mock('undici', async (importOriginal) => ({
  ...(await importOriginal<typeof Undici>()),
  fetch: mockFetch,
}))

const ASIN = 'B08N5WRWNW'
const EMPTY_PRODUCT = { title: null, priceAmount: null, priceCurrency: null, imageUrl: null }

function redirectTo(location: string, status = 301): Response {
  return new Response(null, { status, headers: { location } })
}

async function scrapedAsin(url: string): Promise<string | null> {
  const result = await amazonScraper.scrape(new URL(url), AbortSignal.timeout(5000))
  expect(result.outcome).toBe('blocked')
  expect(result.product).toEqual(EMPTY_PRODUCT)
  return result.shopProductId
}

function requestedUrls(): string[] {
  return mockFetch.mock.calls.map(([url]) => String(url))
}

describe('amazonScraper', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.spyOn(logger, 'warn').mockImplementation(() => undefined)
  })

  it('covers the storefronts and the short link domains', () => {
    expect(amazonScraper.domains).toEqual(
      expect.arrayContaining([
        'amazon.fr',
        'amazon.com',
        'amazon.co.uk',
        'amzn.eu',
        'amzn.to',
        'a.co',
      ]),
    )
  })

  describe('ASIN in the URL', () => {
    it.each([
      `https://www.amazon.fr/dp/${ASIN}`,
      `https://www.amazon.fr/Casque-Audio/dp/${ASIN}/ref=sr_1_1?tag=other-21&utm_source=news`,
      `https://amazon.fr/gp/product/${ASIN}?th=1`,
      `https://m.amazon.co.uk/gp/aw/d/${ASIN}`,
      `https://www.amazon.com/dp/${ASIN.toLowerCase()}`,
    ])('reads the ASIN of %s without any request', async (url) => {
      expect(await scrapedAsin(url)).toBe(ASIN)
      expect(mockFetch).not.toHaveBeenCalled()
    })

    it.each([
      'https://www.amazon.fr/',
      'https://www.amazon.fr/s?k=casque',
      'https://www.amazon.fr/dp/SHORT',
    ])('returns a blocked result without ASIN for %s', async (url) => {
      expect(await scrapedAsin(url)).toBeNull()
      expect(mockFetch).not.toHaveBeenCalled()
    })
  })

  describe('short links', () => {
    it('reads the ASIN from the redirect Location without requesting the Amazon page', async () => {
      mockFetch.mockResolvedValueOnce(
        redirectTo(`https://www.amazon.fr/dp/${ASIN}?ref_=cm_sw_r_cp_ud_dp&th=1`),
      )

      expect(await scrapedAsin('https://amzn.eu/d/abc1234')).toBe(ASIN)
      expect(requestedUrls()).toEqual(['https://amzn.eu/d/abc1234'])
      expect(mockFetch).toHaveBeenCalledWith(
        new URL('https://amzn.eu/d/abc1234'),
        expect.objectContaining({ redirect: 'manual', signal: expect.any(AbortSignal) as unknown }),
      )
    })

    it('reads an http Location without requesting it', async () => {
      mockFetch.mockResolvedValueOnce(redirectTo(`http://www.amazon.com/gp/product/${ASIN}`, 302))

      expect(await scrapedAsin('https://amzn.to/3abcdEF')).toBe(ASIN)
      expect(mockFetch).toHaveBeenCalledOnce()
    })

    it('follows a short link that redirects to another short link', async () => {
      mockFetch
        .mockResolvedValueOnce(redirectTo('https://amzn.eu/d/abc1234'))
        .mockResolvedValueOnce(redirectTo(`https://www.amazon.de/dp/${ASIN}`))

      expect(await scrapedAsin('https://a.co/d/xyz')).toBe(ASIN)
      expect(requestedUrls()).toEqual(['https://a.co/d/xyz', 'https://amzn.eu/d/abc1234'])
    })

    it('gives up after 3 short link hops', async () => {
      mockFetch.mockImplementation(() => Promise.resolve(redirectTo('https://amzn.eu/d/again')))

      expect(await scrapedAsin('https://amzn.eu/d/start')).toBeNull()
      expect(mockFetch).toHaveBeenCalledTimes(3)
    })

    it.each([
      {
        case: 'is not a redirect',
        response: () => new Response('{"message":"Not Found"}', { status: 404 }),
      },
      {
        case: 'redirects outside Amazon',
        response: () => redirectTo(`https://evil.example/dp/${ASIN}`),
      },
      {
        case: 'redirects to a page without ASIN',
        response: () => redirectTo('http://www.amazon.com'),
      },
    ])('returns no ASIN when the short link $case', async ({ response }) => {
      mockFetch.mockResolvedValueOnce(response())

      expect(await scrapedAsin('https://amzn.to/x')).toBeNull()
      expect(mockFetch).toHaveBeenCalledOnce()
    })

    it('returns no ASIN when the short link request fails', async () => {
      mockFetch.mockRejectedValueOnce(new TypeError('fetch failed'))

      expect(await scrapedAsin('https://amzn.eu/d/abc1234')).toBeNull()
      expect(logger.warn).toHaveBeenCalledOnce()
    })
  })
})
