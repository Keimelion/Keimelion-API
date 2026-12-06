import { describe, it, expect, vi, beforeEach } from 'vitest'
import type * as Undici from 'undici'
import { cdiscountScraper } from './cdiscount.scraper.js'

const { mockFetch } = vi.hoisted(() => ({ mockFetch: vi.fn() }))

vi.mock('undici', async (importOriginal) => ({
  ...(await importOriginal<typeof Undici>()),
  fetch: mockFetch,
}))

describe('cdiscountScraper', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('covers cdiscount.com', () => {
    expect(cdiscountScraper.domains).toEqual(['cdiscount.com'])
  })

  it('returns a blocked result at once without requesting the Cloudflare-protected page', async () => {
    const url = new URL('https://www.cdiscount.com/informatique/clavier/f-1070-abc.html')

    expect(await cdiscountScraper.scrape(url, AbortSignal.timeout(5000))).toEqual({
      outcome: 'blocked',
      product: { title: null, priceAmount: null, priceCurrency: null, imageUrl: null },
      shopProductId: null,
    })
    expect(mockFetch).not.toHaveBeenCalled()
  })
})
