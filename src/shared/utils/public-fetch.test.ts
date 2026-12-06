import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { LookupAddress } from 'node:dns'
import type * as Dns from 'node:dns'
import type * as Undici from 'undici'
import {
  BLOCKED_ADDRESS_ERROR,
  fetchPublicResource,
  fetchRedirectLocation,
  isBlockedAddress,
} from './public-fetch.js'
import { logger } from './logger.js'

const { mockFetch, mockLookup } = vi.hoisted(() => ({ mockFetch: vi.fn(), mockLookup: vi.fn() }))

vi.mock('undici', async (importOriginal) => ({
  ...(await importOriginal<typeof Undici>()),
  fetch: mockFetch,
}))
vi.mock('node:dns', async (importOriginal) => ({
  ...(await importOriginal<typeof Dns>()),
  lookup: mockLookup,
}))

const MAX_BYTES = 1024

type LookupCallback = (error: Error | null, addresses: LookupAddress[]) => void

function resolveTo(addresses: LookupAddress[]): void {
  mockLookup.mockImplementation(
    (_hostname: string, _options: unknown, callback: LookupCallback) => {
      callback(null, addresses)
    },
  )
}

async function useRealFetch(): Promise<void> {
  const actual = await vi.importActual<typeof Undici>('undici')
  mockFetch.mockImplementation(actual.fetch)
}

describe('isBlockedAddress', () => {
  it.each([
    '0.0.0.0',
    '10.1.2.3',
    '100.64.0.1',
    '127.0.0.1',
    '169.254.169.254',
    '172.16.0.1',
    '172.31.255.255',
    '192.168.1.1',
    '198.18.0.1',
    '224.0.0.1',
    '255.255.255.255',
    '::',
    '::1',
    '::ffff:127.0.0.1',
    '::ffff:7f00:1',
    '::ffff:10.0.0.1',
    '64:ff9b::a00:1',
    '2002:a00:1::',
    'fc00::1',
    'fd12:3456::1',
    'fe80::1',
    'ff02::1',
    'not-an-ip',
  ])('blocks %s', (address) => {
    expect(isBlockedAddress(address)).toBe(true)
  })

  it.each([
    '8.8.8.8',
    '93.184.216.34',
    '172.32.0.1',
    '100.128.0.1',
    '::ffff:8.8.8.8',
    '2606:4700::1111',
  ])('allows the public address %s', (address) => {
    expect(isBlockedAddress(address)).toBe(false)
  })
})

describe('fetchPublicResource', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.spyOn(logger, 'warn').mockImplementation(() => undefined)
  })

  it.each([
    'https://127.0.0.1/',
    'https://[::1]/',
    'https://[::ffff:169.254.169.254]/',
    'https://10.0.0.1:8443/x',
  ])('refuses the private IP literal %s without any request', async (url) => {
    expect(await fetchPublicResource(new URL(url), MAX_BYTES)).toBeNull()
    expect(mockFetch).not.toHaveBeenCalled()
  })

  it.each(['http://shop.example/p', 'ftp://shop.example/p'])(
    'refuses the non-https URL %s',
    async (url) => {
      expect(await fetchPublicResource(new URL(url), MAX_BYTES)).toBeNull()
      expect(mockFetch).not.toHaveBeenCalled()
    },
  )

  it('refuses at connect time a hostname resolving to a private address', async () => {
    await useRealFetch()
    resolveTo([{ address: '10.0.0.5', family: 4 }])

    expect(
      await fetchPublicResource(new URL('https://rebind.shop.example/p'), MAX_BYTES),
    ).toBeNull()

    expect(mockLookup).toHaveBeenCalledWith(
      'rebind.shop.example',
      expect.objectContaining({ all: true }),
      expect.any(Function),
    )
    const [[logged]] = vi.mocked(logger.warn).mock.calls as unknown as [
      [{ err: Error & { cause?: Error } }],
    ]
    expect(logged.err.cause?.message).toBe(BLOCKED_ADDRESS_ERROR)
  })

  it('refuses a hostname when any of its resolved addresses is private', async () => {
    await useRealFetch()
    resolveTo([
      { address: '93.184.216.34', family: 4 },
      { address: '::1', family: 6 },
    ])

    expect(await fetchPublicResource(new URL('https://mixed.shop.example/p'), MAX_BYTES)).toBeNull()

    const [[logged]] = vi.mocked(logger.warn).mock.calls as unknown as [
      [{ err: Error & { cause?: Error } }],
    ]
    expect(logged.err.cause?.message).toBe(BLOCKED_ADDRESS_ERROR)
  })
})

describe('fetchPublicResource request headers', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('sends the bot User-Agent by default', async () => {
    mockFetch.mockResolvedValueOnce(new Response('ok'))

    await fetchPublicResource(new URL('https://shop.example/p'), MAX_BYTES)

    expect(mockFetch).toHaveBeenCalledWith(
      new URL('https://shop.example/p'),
      expect.objectContaining({
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; KeimelionBot/1.0)' },
      }),
    )
  })

  it('adds the given headers, which override the default User-Agent, on every redirect hop', async () => {
    const headers = { 'User-Agent': 'Browser/1.0', 'Accept-Language': 'fr-FR' }
    mockFetch
      .mockResolvedValueOnce(new Response(null, { status: 302, headers: { location: '/next' } }))
      .mockResolvedValueOnce(new Response('ok'))

    await fetchPublicResource(new URL('https://shop.example/p'), MAX_BYTES, { headers })

    expect(mockFetch.mock.calls.map(([, init]) => (init as { headers: unknown }).headers)).toEqual([
      headers,
      headers,
    ])
  })
})

describe('fetchRedirectLocation', () => {
  const SHORT_URL = new URL('https://short.example/d/abc')

  beforeEach(() => {
    vi.clearAllMocks()
    vi.spyOn(logger, 'warn').mockImplementation(() => undefined)
  })

  it('returns the absolute redirect target without requesting it nor reading the body', async () => {
    const cancel = vi.fn(() => Promise.resolve())
    const response = new Response('moved', { status: 301, headers: { location: '/dp/B08N5WRWNW' } })
    vi.spyOn(response.body as ReadableStream, 'cancel').mockImplementation(cancel)
    mockFetch.mockResolvedValueOnce(response)

    expect((await fetchRedirectLocation(SHORT_URL))?.href).toBe(
      'https://short.example/dp/B08N5WRWNW',
    )
    expect(mockFetch).toHaveBeenCalledOnce()
    expect(mockFetch).toHaveBeenCalledWith(
      SHORT_URL,
      expect.objectContaining({ redirect: 'manual' }),
    )
    expect(cancel).toHaveBeenCalledOnce()
  })

  it('returns an http or private target as is, since it is never requested', async () => {
    mockFetch.mockResolvedValueOnce(
      new Response(null, { status: 302, headers: { location: 'http://10.0.0.1/x' } }),
    )

    expect((await fetchRedirectLocation(SHORT_URL))?.href).toBe('http://10.0.0.1/x')
    expect(mockFetch).toHaveBeenCalledOnce()
  })

  it.each([
    { case: 'is not a redirect', response: () => new Response('page') },
    { case: 'has no Location', response: () => new Response(null, { status: 302 }) },
    {
      case: 'has an unparsable Location',
      response: () => new Response(null, { status: 302, headers: { location: 'https://[bad' } }),
    },
  ])('returns null when the answer $case', async ({ response }) => {
    mockFetch.mockResolvedValueOnce(response())

    expect(await fetchRedirectLocation(SHORT_URL)).toBeNull()
  })

  it.each(['https://127.0.0.1/d/abc', 'http://short.example/d/abc'])(
    'refuses %s without any request',
    async (url) => {
      expect(await fetchRedirectLocation(new URL(url))).toBeNull()
      expect(mockFetch).not.toHaveBeenCalled()
    },
  )

  it('returns null and logs when the request fails', async () => {
    mockFetch.mockRejectedValueOnce(new TypeError('fetch failed'))

    expect(await fetchRedirectLocation(SHORT_URL)).toBeNull()
    expect(logger.warn).toHaveBeenCalledOnce()
  })

  it('refuses at connect time a hostname resolving to a private address', async () => {
    await useRealFetch()
    resolveTo([{ address: '10.0.0.5', family: 4 }])

    expect(await fetchRedirectLocation(new URL('https://rebind.short.example/d'))).toBeNull()

    const [[logged]] = vi.mocked(logger.warn).mock.calls as unknown as [
      [{ err: Error & { cause?: Error } }],
    ]
    expect(logged.err.cause?.message).toBe(BLOCKED_ADDRESS_ERROR)
  })
})
