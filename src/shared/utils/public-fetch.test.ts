import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { LookupAddress } from 'node:dns'
import type * as Dns from 'node:dns'
import type * as Undici from 'undici'
import { BLOCKED_ADDRESS_ERROR, fetchPublicResource, isBlockedAddress } from './public-fetch.js'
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
