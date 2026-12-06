import { readFileSync } from 'node:fs'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import type * as Undici from 'undici'
import { logger } from '../../../../shared/utils/logger.js'
import { fnacScraper } from './fnac.scraper.js'

const { mockFetch } = vi.hoisted(() => ({ mockFetch: vi.fn() }))

vi.mock('undici', async (importOriginal) => ({
  ...(await importOriginal<typeof Undici>()),
  fetch: mockFetch,
}))

const PRODUCT_URL = new URL('https://www.fnac.com/a20632659/Astro-Bot-PS5-Jeu-video-Playstation-5')
const EMPTY_RESULT = {
  outcome: 'empty',
  product: { title: null, priceAmount: null, priceCurrency: null, imageUrl: null },
  shopProductId: null,
}

function fixtureResponse(name: string): Response {
  return new Response(readFileSync(new URL(`../fixtures/${name}`, import.meta.url)), {
    headers: { 'content-type': 'text/html; charset=utf-8' },
  })
}

describe('fnacScraper', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.spyOn(logger, 'warn').mockImplementation(() => undefined)
  })

  it('covers fnac.com', () => {
    expect(fnacScraper.domains).toEqual(['fnac.com'])
  })

  it('reads title, price, currency and image from the JSON-LD of a recorded Fnac product page', async () => {
    mockFetch.mockResolvedValueOnce(fixtureResponse('fnac-product.html'))

    expect(await fnacScraper.scrape(PRODUCT_URL, AbortSignal.timeout(5000))).toEqual({
      outcome: 'ok',
      product: {
        title: 'Astro Bot PS5',
        priceAmount: '49.99',
        priceCurrency: 'EUR',
        imageUrl:
          'https://static.fnac-static.com/multimedia/Images/58/B5/C0/16/23858008-1505-3756-1/tsp20251005114617/Astro-Bot-PS5.jpg',
      },
      shopProductId: null,
    })
  })

  it('sends browser-like headers, the bot User-Agent being refused by DataDome', async () => {
    mockFetch.mockResolvedValueOnce(fixtureResponse('fnac-product.html'))
    const signal = AbortSignal.timeout(5000)

    await fnacScraper.scrape(PRODUCT_URL, signal)

    expect(mockFetch).toHaveBeenCalledOnce()
    expect(mockFetch).toHaveBeenCalledWith(
      PRODUCT_URL,
      expect.objectContaining({
        signal,
        headers: expect.objectContaining({
          'User-Agent': expect.not.stringContaining('KeimelionBot') as unknown,
          Accept: expect.stringContaining('text/html') as unknown,
          'Accept-Language': expect.stringMatching(/^fr-FR/) as unknown,
        }) as unknown,
      }),
    )
  })

  it('ignores the page <title> and Open Graph tags: only the JSON-LD Product is read', async () => {
    mockFetch.mockResolvedValueOnce(fixtureResponse('generic-twitter-card.html'))

    expect(await fnacScraper.scrape(PRODUCT_URL, AbortSignal.timeout(5000))).toEqual(EMPTY_RESULT)
  })

  it('returns an empty result when DataDome answers 403', async () => {
    mockFetch.mockResolvedValueOnce(new Response('<html>blocked</html>', { status: 403 }))

    expect(await fnacScraper.scrape(PRODUCT_URL, AbortSignal.timeout(5000))).toEqual(EMPTY_RESULT)
  })
})
