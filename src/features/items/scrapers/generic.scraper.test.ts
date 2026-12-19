import { readFileSync } from 'node:fs'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import type * as Undici from 'undici'
import { logger } from '../../../shared/utils/logger.js'
import { genericScraper } from './generic.scraper.js'
import type { ScrapeResult } from './scraper.types.js'

const { mockFetch } = vi.hoisted(() => ({ mockFetch: vi.fn() }))

vi.mock('undici', async (importOriginal) => ({
  ...(await importOriginal<typeof Undici>()),
  fetch: mockFetch,
}))

const PAGE_URL = new URL('https://shop.example/p/42')
const ONE_MEGABYTE = 1_000_000
const EMPTY_PRODUCT = { title: null, priceAmount: null, priceCurrency: null, imageUrl: null }

function fixture(name: string): string {
  return readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8')
}

function htmlResponse(html: string, status = 200): Response {
  return new Response(html, { status, headers: { 'content-type': 'text/html; charset=utf-8' } })
}

function htmlPage(head: string, status = 200): Response {
  return htmlResponse(`<html><head>${head}</head><body></body></html>`, status)
}

function redirectTo(location: string): Response {
  return new Response(null, { status: 302, headers: { location } })
}

function streamOfChunks(chunks: Uint8Array[]): {
  stream: ReadableStream<Uint8Array>
  pulls: () => number
} {
  let pulled = 0
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      const chunk = chunks[pulled]
      if (chunk === undefined) {
        controller.close()
        return
      }
      pulled += 1
      controller.enqueue(chunk)
    },
  })
  return { stream, pulls: () => pulled }
}

function requestedUrls(): string[] {
  return mockFetch.mock.calls.map(([url]) => String(url))
}

async function scrape(url: URL = PAGE_URL): Promise<ScrapeResult> {
  return genericScraper.scrape(url, AbortSignal.timeout(5000))
}

describe('genericScraper', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.spyOn(logger, 'warn').mockImplementation(() => undefined)
  })

  describe('request', () => {
    it('sends browser-like headers through the guarded fetcher with the shared deadline', async () => {
      mockFetch.mockResolvedValueOnce(htmlPage('<meta property="og:title" content="Lamp">'))
      const signal = AbortSignal.timeout(5000)

      await genericScraper.scrape(PAGE_URL, signal)

      expect(mockFetch).toHaveBeenCalledWith(
        PAGE_URL,
        expect.objectContaining({
          redirect: 'manual',
          signal,
          headers: expect.objectContaining({
            'User-Agent': expect.stringContaining('Mozilla/5.0 (Windows NT') as unknown,
            Accept: expect.stringContaining('text/html') as unknown,
            'Accept-Language': expect.stringMatching(/^fr-FR/) as unknown,
          }) as unknown,
        }),
      )
    })
  })

  describe('Open Graph', () => {
    it('reads title, price, currency and the absolute image URL without downloading the image', async () => {
      mockFetch.mockResolvedValueOnce(htmlResponse(fixture('generic-open-graph.html')))

      const result = await scrape()

      expect(result).toEqual({
        outcome: 'ok',
        product: {
          title: 'Casque & micro édition "pro"',
          priceAmount: '129.99',
          priceCurrency: 'EUR',
          imageUrl: 'https://shop.example/img/42.png',
        },
        shopProductId: null,
      })
      expect(requestedUrls()).toEqual([PAGE_URL.href])
    })

    it('prefers og:image:secure_url and keeps only an https image URL', async () => {
      mockFetch
        .mockResolvedValueOnce(
          htmlPage(
            '<meta property="og:image" content="https://cdn.shop.example/a.png"><meta property="og:image:secure_url" content="https://cdn.shop.example/b.png">',
          ),
        )
        .mockResolvedValueOnce(
          htmlPage('<meta property="og:image" content="http://cdn.shop.example/x.png">'),
        )

      expect((await scrape()).product.imageUrl).toBe('https://cdn.shop.example/b.png')
      expect((await scrape()).product.imageUrl).toBeNull()
    })

    it('falls back to the product:price tags when og:price is absent', async () => {
      mockFetch.mockResolvedValueOnce(
        htmlPage(
          '<meta property="product:price:amount" content="19,99"><meta property="product:price:currency" content="eur">',
        ),
      )

      expect((await scrape()).product).toEqual({
        ...EMPTY_PRODUCT,
        priceAmount: '19,99',
        priceCurrency: 'eur',
      })
    })

    it('returns only the title when the page has no price nor image', async () => {
      mockFetch.mockResolvedValueOnce(htmlPage('<meta property="og:title" content="Board game">'))

      expect(await scrape()).toEqual({
        outcome: 'ok',
        product: { ...EMPTY_PRODUCT, title: 'Board game' },
        shopProductId: null,
      })
      expect(mockFetch).toHaveBeenCalledOnce()
    })

    it('ignores a meta attribute whose name merely ends like a read one', async () => {
      mockFetch.mockResolvedValueOnce(
        htmlPage('<meta data-property="og:title" data-content="Spoofed">'),
      )

      expect(await scrape()).toEqual({
        outcome: 'empty',
        product: EMPTY_PRODUCT,
        shopProductId: null,
      })
    })
  })

  describe('JSON-LD and fallbacks', () => {
    it('reads the JSON-LD Product from an @graph when the page has no Open Graph tags', async () => {
      mockFetch.mockResolvedValueOnce(htmlResponse(fixture('generic-json-ld-graph.html')))

      expect((await scrape()).product).toEqual({
        title: 'Lampe de chevet « Lune » & abat-jour',
        priceAmount: '1299.5',
        priceCurrency: 'EUR',
        imageUrl: 'https://shop.example/media/lampe.jpg',
      })
    })

    it('completes the Open Graph fields with the JSON-LD Product field by field', async () => {
      mockFetch.mockResolvedValueOnce(
        htmlPage(`
          <meta property="og:title" content="OG title">
          <meta property="og:image" content="http://cdn.shop.example/insecure.png">
          <meta property="og:price:amount" content="12">
          <script type="application/ld+json">
            {"@type":"Product","name":"JSON-LD name","image":"https://cdn.shop.example/ld.png",
             "offers":{"price":"10.50","priceCurrency":"EUR"}}
          </script>`),
      )

      expect((await scrape()).product).toEqual({
        title: 'OG title',
        priceAmount: '10.50',
        priceCurrency: 'EUR',
        imageUrl: 'https://cdn.shop.example/ld.png',
      })
    })

    it('keeps a lone Open Graph amount when no source has both amount and currency', async () => {
      mockFetch.mockResolvedValueOnce(htmlPage('<meta property="og:price:amount" content="12">'))

      expect((await scrape()).product).toEqual({ ...EMPTY_PRODUCT, priceAmount: '12' })
    })

    it('falls back to the twitter:* tags', async () => {
      mockFetch.mockResolvedValueOnce(htmlResponse(fixture('generic-twitter-card.html')))

      expect((await scrape()).product).toEqual({
        ...EMPTY_PRODUCT,
        title: 'Mug isotherme',
        imageUrl: 'https://cdn.tiny-shop.example/mug.jpg',
      })
    })

    it('falls back to the first <title> of the page, entities decoded and trimmed', async () => {
      mockFetch.mockResolvedValueOnce(htmlResponse(fixture('generic-title-only.html')))

      expect(await scrape()).toEqual({
        outcome: 'ok',
        product: { ...EMPTY_PRODUCT, title: 'Jeu de société & cartes' },
        shopProductId: null,
      })
    })
  })

  describe('hostile markup', () => {
    it('keeps the tags read before an unterminated quote, a ">" in a quoted value, and skips a cut JSON-LD block', async () => {
      mockFetch.mockResolvedValueOnce(htmlResponse(fixture('generic-hostile.html')))

      expect(await scrape()).toEqual({
        outcome: 'ok',
        product: { ...EMPTY_PRODUCT, title: "Size > 40 & 'wide'" },
        shopProductId: null,
      })
    })

    it.each([
      { case: 'meta tags with unbalanced quotes', markup: '<meta \'"'.repeat(100_000) },
      {
        case: 'unterminated script tags',
        markup: '<script type="application/ld+json">'.repeat(30_000),
      },
      { case: 'unterminated title tags', markup: '<title'.repeat(100_000) },
    ])('stays fast on $case', async ({ markup }) => {
      mockFetch.mockResolvedValueOnce(
        htmlPage(`<meta property="og:title" content="Lamp">${markup}`),
      )

      const startedAt = performance.now()
      const result = await scrape()

      expect(result.product.title).toBe('Lamp')
      expect(performance.now() - startedAt).toBeLessThan(500)
    })
  })

  describe('charset', () => {
    it.each([
      { case: 'the Content-Type header', contentType: 'text/html; charset=ISO-8859-1', head: '' },
      { case: 'a meta charset', contentType: 'text/html', head: '<meta charset="windows-1252">' },
      {
        case: 'a meta http-equiv',
        contentType: 'text/html',
        head: '<meta http-equiv="Content-Type" content="text/html; charset=iso-8859-1">',
      },
    ])('decodes the page with the charset declared by $case', async ({ contentType, head }) => {
      const html = `<html><head>${head}<meta property="og:title" content="Théière"></head></html>`
      mockFetch.mockResolvedValueOnce(
        new Response(Buffer.from(html, 'latin1'), { headers: { 'content-type': contentType } }),
      )

      expect((await scrape()).product.title).toBe('Théière')
    })

    it('falls back to UTF-8 when the declared charset is unknown', async () => {
      mockFetch.mockResolvedValueOnce(
        new Response('<meta property="og:title" content="Théière">', {
          headers: { 'content-type': 'text/html; charset=not-a-charset' },
        }),
      )

      expect((await scrape()).product.title).toBe('Théière')
    })
  })

  describe('unavailable pages', () => {
    const EMPTY_RESULT = { outcome: 'empty', product: EMPTY_PRODUCT, shopProductId: null }

    it('returns an empty result when the page answers 4xx', async () => {
      mockFetch.mockResolvedValueOnce(
        htmlPage('<meta property="og:title" content="Not found">', 404),
      )

      expect(await scrape()).toEqual(EMPTY_RESULT)
    })

    it('returns an empty result when the body is empty', async () => {
      mockFetch.mockResolvedValueOnce(
        new Response('', { headers: { 'content-type': 'text/html' } }),
      )

      expect(await scrape()).toEqual(EMPTY_RESULT)
    })

    it('returns an empty result when the resource is not HTML', async () => {
      mockFetch.mockResolvedValueOnce(
        new Response('{"og:title":"x"}', { headers: { 'content-type': 'application/json' } }),
      )

      expect(await scrape()).toEqual(EMPTY_RESULT)
    })

    it('returns an empty result when the request times out or DNS fails', async () => {
      mockFetch.mockRejectedValueOnce(
        new DOMException('The operation was aborted due to timeout', 'TimeoutError'),
      )

      expect(await scrape()).toEqual(EMPTY_RESULT)
      expect(logger.warn).toHaveBeenCalledOnce()
    })

    it('stops reading an oversized page at 1 MB and parses only what it read', async () => {
      const encoder = new TextEncoder()
      const filler = new Uint8Array(ONE_MEGABYTE / 4)
      const { stream, pulls } = streamOfChunks([
        encoder.encode('<meta property="og:title" content="Early title">'),
        ...Array.from({ length: 40 }, () => filler),
        encoder.encode('<meta property="og:price:amount" content="1.00">'),
      ])
      mockFetch.mockResolvedValueOnce(
        new Response(stream, { headers: { 'content-type': 'text/html' } }),
      )

      expect((await scrape()).product).toEqual({ ...EMPTY_PRODUCT, title: 'Early title' })
      expect(pulls()).toBeLessThan(10)
    })
  })

  describe('redirects and SSRF guard', () => {
    it('follows a redirect to another public https page and resolves the image against it', async () => {
      mockFetch
        .mockResolvedValueOnce(redirectTo('https://www.shop.example/p/42-casque'))
        .mockResolvedValueOnce(
          htmlPage(
            '<meta property="og:title" content="Casque"><meta property="og:image" content="/i.png">',
          ),
        )

      expect((await scrape()).product).toEqual({
        ...EMPTY_PRODUCT,
        title: 'Casque',
        imageUrl: 'https://www.shop.example/i.png',
      })
      expect(requestedUrls()).toEqual([PAGE_URL.href, 'https://www.shop.example/p/42-casque'])
    })

    it.each(['https://127.0.0.1/admin', 'http://shop.example/p/42', 'https://[::ffff:10.0.0.1]/'])(
      'refuses to follow a redirect to %s',
      async (location) => {
        mockFetch.mockResolvedValueOnce(redirectTo(location))

        expect((await scrape()).outcome).toBe('empty')
        expect(mockFetch).toHaveBeenCalledOnce()
      },
    )

    it('gives up after 3 redirects', async () => {
      mockFetch.mockImplementation(() => Promise.resolve(redirectTo('/again')))

      expect((await scrape()).outcome).toBe('empty')
      expect(mockFetch).toHaveBeenCalledTimes(4)
    })

    it('returns an empty result for a private IP literal without any request', async () => {
      expect((await scrape(new URL('https://192.168.1.1/p'))).outcome).toBe('empty')
      expect(mockFetch).not.toHaveBeenCalled()
    })
  })
})
