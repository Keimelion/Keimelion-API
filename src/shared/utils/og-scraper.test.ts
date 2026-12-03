import { describe, it, expect, vi, beforeEach } from 'vitest'
import type * as Undici from 'undici'
import { env } from '../../config/env.js'
import { downloadPublicImage, scrapeProductPage } from './og-scraper.js'
import { logger } from './logger.js'

const { mockFetch } = vi.hoisted(() => ({ mockFetch: vi.fn() }))

vi.mock('undici', async (importOriginal) => ({
  ...(await importOriginal<typeof Undici>()),
  fetch: mockFetch,
}))

const PAGE_URL = new URL('https://shop.example/p/42')
const IMAGE_BYTES = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a])
const ONE_MEGABYTE = 1_000_000
const EMPTY_PAGE = { title: null, priceAmount: null, priceCurrency: null, imageUrl: null }
const IMAGE_URL = new URL('https://cdn.shop.example/big.png')

function htmlPage(head: string, status = 200): Response {
  return new Response(`<html><head>${head}</head><body></body></html>`, {
    status,
    headers: { 'content-type': 'text/html; charset=utf-8' },
  })
}

function imageResponse(
  body: Buffer | ReadableStream<Uint8Array> = IMAGE_BYTES,
  contentType = 'image/png',
): Response {
  return new Response(body, { headers: { 'content-type': contentType } })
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

describe('scrapeProductPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.spyOn(logger, 'warn').mockImplementation(() => undefined)
  })

  it('reads title, price, currency and the absolute image URL without downloading the image', async () => {
    mockFetch.mockResolvedValueOnce(
      htmlPage(`
          <meta property="og:title" content="Casque &amp; micro &#233;dition &quot;pro&quot;">
          <meta content="129.99" property="og:price:amount" />
          <meta property='og:price:currency' content='EUR'>
          <meta property="og:image" content="/img/42.png">`),
    )

    const page = await scrapeProductPage(PAGE_URL)

    expect(page).toEqual({
      title: 'Casque & micro édition "pro"',
      priceAmount: '129.99',
      priceCurrency: 'EUR',
      imageUrl: 'https://shop.example/img/42.png',
    })
    expect(requestedUrls()).toEqual([PAGE_URL.href])
    expect(mockFetch).toHaveBeenCalledWith(
      PAGE_URL,
      expect.objectContaining({ redirect: 'manual', signal: expect.any(AbortSignal) as unknown }),
    )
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

    expect((await scrapeProductPage(PAGE_URL)).imageUrl).toBe('https://cdn.shop.example/b.png')
    expect((await scrapeProductPage(PAGE_URL)).imageUrl).toBeNull()
  })

  it('keeps a ">" inside a quoted attribute value', async () => {
    mockFetch.mockResolvedValueOnce(
      htmlPage(
        `<meta property="og:title" content="Size > 40 & 'wide'"><meta property="og:price:amount" content="5">`,
      ),
    )

    const page = await scrapeProductPage(PAGE_URL)

    expect(page.title).toBe("Size > 40 & 'wide'")
    expect(page.priceAmount).toBe('5')
  })

  it('keeps the tags read before an unterminated quote and stops there', async () => {
    mockFetch.mockResolvedValueOnce(
      htmlPage(
        '<meta property="og:title" content="Lamp"><meta name="x" content="broken><meta property="og:price:amount" content="5">',
      ),
    )

    expect(await scrapeProductPage(PAGE_URL)).toEqual({ ...EMPTY_PAGE, title: 'Lamp' })
  })

  it('stays fast on hostile markup full of unbalanced quotes', async () => {
    const hostile = `<meta property="og:title" content="Lamp">${'<meta \'"'.repeat(100_000)}`
    mockFetch.mockResolvedValueOnce(htmlPage(hostile))

    const startedAt = performance.now()
    const page = await scrapeProductPage(PAGE_URL)

    expect(page.title).toBe('Lamp')
    expect(performance.now() - startedAt).toBeLessThan(500)
  })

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

    expect((await scrapeProductPage(PAGE_URL)).title).toBe('Théière')
  })

  it('falls back to UTF-8 when the declared charset is unknown', async () => {
    mockFetch.mockResolvedValueOnce(
      new Response('<meta property="og:title" content="Théière">', {
        headers: { 'content-type': 'text/html; charset=not-a-charset' },
      }),
    )

    expect((await scrapeProductPage(PAGE_URL)).title).toBe('Théière')
  })

  it('returns only the title when the page has no price nor image', async () => {
    mockFetch.mockResolvedValueOnce(htmlPage('<meta property="og:title" content="Board game">'))

    expect(await scrapeProductPage(PAGE_URL)).toEqual({ ...EMPTY_PAGE, title: 'Board game' })
    expect(mockFetch).toHaveBeenCalledOnce()
  })

  it('falls back to the product:price tags when og:price is absent', async () => {
    mockFetch.mockResolvedValueOnce(
      htmlPage(
        '<meta property="product:price:amount" content="19,99"><meta property="product:price:currency" content="eur">',
      ),
    )

    expect(await scrapeProductPage(PAGE_URL)).toEqual({
      ...EMPTY_PAGE,
      priceAmount: '19,99',
      priceCurrency: 'eur',
    })
  })

  it('returns empty fields when the page has no Open Graph tags', async () => {
    mockFetch.mockResolvedValueOnce(
      htmlPage('<title>Plain page</title><meta name="description" content="x">'),
    )

    expect(await scrapeProductPage(PAGE_URL)).toEqual(EMPTY_PAGE)
  })

  it('ignores a meta attribute whose name merely ends like a read one', async () => {
    mockFetch.mockResolvedValueOnce(
      htmlPage('<meta data-property="og:title" data-content="Spoofed">'),
    )

    expect(await scrapeProductPage(PAGE_URL)).toEqual(EMPTY_PAGE)
  })

  it('returns empty fields when the page answers 4xx', async () => {
    mockFetch.mockResolvedValueOnce(htmlPage('<meta property="og:title" content="Not found">', 404))

    expect(await scrapeProductPage(PAGE_URL)).toEqual(EMPTY_PAGE)
  })

  it('returns empty fields when the body is empty', async () => {
    mockFetch.mockResolvedValueOnce(new Response('', { headers: { 'content-type': 'text/html' } }))

    expect(await scrapeProductPage(PAGE_URL)).toEqual(EMPTY_PAGE)
  })

  it('returns empty fields when the resource is not HTML', async () => {
    mockFetch.mockResolvedValueOnce(
      new Response('{"og:title":"x"}', { headers: { 'content-type': 'application/json' } }),
    )

    expect(await scrapeProductPage(PAGE_URL)).toEqual(EMPTY_PAGE)
  })

  it('returns empty fields when the request times out or DNS fails', async () => {
    mockFetch.mockRejectedValueOnce(
      new DOMException('The operation was aborted due to timeout', 'TimeoutError'),
    )

    expect(await scrapeProductPage(PAGE_URL)).toEqual(EMPTY_PAGE)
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

    expect(await scrapeProductPage(PAGE_URL)).toEqual({ ...EMPTY_PAGE, title: 'Early title' })
    expect(pulls()).toBeLessThan(10)
  })

  it('follows a redirect to another public https page', async () => {
    mockFetch
      .mockResolvedValueOnce(redirectTo('/p/42-casque'))
      .mockResolvedValueOnce(htmlPage('<meta property="og:title" content="Casque">'))

    expect((await scrapeProductPage(PAGE_URL)).title).toBe('Casque')
    expect(requestedUrls()).toEqual([PAGE_URL.href, 'https://shop.example/p/42-casque'])
  })

  it.each(['https://127.0.0.1/admin', 'http://shop.example/p/42', 'https://[::ffff:10.0.0.1]/'])(
    'refuses to follow a redirect to %s',
    async (location) => {
      mockFetch.mockResolvedValueOnce(redirectTo(location))

      expect(await scrapeProductPage(PAGE_URL)).toEqual(EMPTY_PAGE)
      expect(mockFetch).toHaveBeenCalledOnce()
    },
  )

  it('gives up after 3 redirects', async () => {
    mockFetch.mockImplementation(() => Promise.resolve(redirectTo('/again')))

    expect(await scrapeProductPage(PAGE_URL)).toEqual(EMPTY_PAGE)
    expect(mockFetch).toHaveBeenCalledTimes(4)
  })

  it('returns empty fields for a private IP literal without any request', async () => {
    expect(await scrapeProductPage(new URL('https://192.168.1.1/p'))).toEqual(EMPTY_PAGE)
    expect(mockFetch).not.toHaveBeenCalled()
  })
})

describe('downloadPublicImage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.spyOn(logger, 'warn').mockImplementation(() => undefined)
  })

  it('downloads an image with its own deadline', async () => {
    mockFetch.mockResolvedValueOnce(imageResponse())

    expect(await downloadPublicImage(IMAGE_URL)).toEqual(IMAGE_BYTES)
    expect(mockFetch).toHaveBeenCalledWith(
      IMAGE_URL,
      expect.objectContaining({ redirect: 'manual', signal: expect.any(AbortSignal) as unknown }),
    )
  })

  it('drops an image larger than the upload limit without reading it all', async () => {
    const chunkCount = Math.ceil(env.UPLOADS_MAX_SIZE_BYTES / ONE_MEGABYTE) + 5
    const { stream, pulls } = streamOfChunks(
      Array.from({ length: chunkCount }, () => new Uint8Array(ONE_MEGABYTE)),
    )
    mockFetch.mockResolvedValueOnce(imageResponse(stream))

    expect(await downloadPublicImage(IMAGE_URL)).toBeNull()
    expect(pulls()).toBeLessThan(chunkCount)
  })

  it('drops a resource that is not served as an image', async () => {
    mockFetch.mockResolvedValueOnce(imageResponse(IMAGE_BYTES, 'text/html'))

    expect(await downloadPublicImage(IMAGE_URL)).toBeNull()
  })

  it.each([
    'http://cdn.shop.example/x.png',
    'https://169.254.169.254/latest/meta-data',
    'https://[fd00::1]/x.png',
  ])('never requests %s', async (imageUrl) => {
    expect(await downloadPublicImage(new URL(imageUrl))).toBeNull()
    expect(mockFetch).not.toHaveBeenCalled()
  })
})
