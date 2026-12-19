import { describe, it, expect, vi, beforeEach } from 'vitest'
import type * as Undici from 'undici'
import { env } from '../../config/env.js'
import { downloadPublicImage } from './public-image.js'
import { logger } from './logger.js'

const { mockFetch } = vi.hoisted(() => ({ mockFetch: vi.fn() }))

vi.mock('undici', async (importOriginal) => ({
  ...(await importOriginal<typeof Undici>()),
  fetch: mockFetch,
}))

const IMAGE_BYTES = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a])
const ONE_MEGABYTE = 1_000_000
const IMAGE_URL = new URL('https://cdn.shop.example/big.png')

function imageResponse(
  body: Buffer | ReadableStream<Uint8Array> = IMAGE_BYTES,
  contentType = 'image/png',
): Response {
  return new Response(body, { headers: { 'content-type': contentType } })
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

  it('returns null when the request fails', async () => {
    mockFetch.mockRejectedValueOnce(new TypeError('fetch failed'))

    expect(await downloadPublicImage(IMAGE_URL)).toBeNull()
    expect(logger.warn).toHaveBeenCalledOnce()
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
