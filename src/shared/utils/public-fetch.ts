import { lookup } from 'node:dns'
import type { LookupAddress, LookupOptions } from 'node:dns'
import { BlockList, isIP } from 'node:net'
import { Agent, fetch } from 'undici'
import type { Response } from 'undici'
import { logger } from './logger.js'

export const BLOCKED_ADDRESS_ERROR = 'public_fetch_blocked_address'

export interface PublicResource {
  body: Buffer
  contentType: string | null
  url: URL
  isTruncated: boolean
}

export interface PublicFetchOptions {
  signal?: AbortSignal
  headers?: Readonly<Record<string, string>>
}

type LookupCallback = (
  error: NodeJS.ErrnoException | null,
  address: string | LookupAddress[],
  family?: number,
) => void

interface BlockedRange {
  network: string
  prefix: number
  type: 'ipv4' | 'ipv6'
}

const DEFAULT_FETCH_TIMEOUT_MS = 5000
const MAX_REDIRECTS = 3
const FETCHABLE_PROTOCOL = 'https:'
const USER_AGENT = 'Mozilla/5.0 (compatible; KeimelionBot/1.0)'
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308])
const IPV4_FAMILY = 4

// Non-public destinations: loopback, private, link-local, CGNAT, documentation, benchmark, multicast,
// reserved, and the IPv6 transition prefixes that embed an IPv4 address (NAT64, 6to4, Teredo).
// IPv4-mapped IPv6 addresses (::ffff:a.b.c.d) are matched against the IPv4 ranges by BlockList.
const BLOCKED_RANGES: readonly BlockedRange[] = [
  { network: '0.0.0.0', prefix: 8, type: 'ipv4' },
  { network: '10.0.0.0', prefix: 8, type: 'ipv4' },
  { network: '100.64.0.0', prefix: 10, type: 'ipv4' },
  { network: '127.0.0.0', prefix: 8, type: 'ipv4' },
  { network: '169.254.0.0', prefix: 16, type: 'ipv4' },
  { network: '172.16.0.0', prefix: 12, type: 'ipv4' },
  { network: '192.0.0.0', prefix: 24, type: 'ipv4' },
  { network: '192.0.2.0', prefix: 24, type: 'ipv4' },
  { network: '192.168.0.0', prefix: 16, type: 'ipv4' },
  { network: '198.18.0.0', prefix: 15, type: 'ipv4' },
  { network: '198.51.100.0', prefix: 24, type: 'ipv4' },
  { network: '203.0.113.0', prefix: 24, type: 'ipv4' },
  { network: '224.0.0.0', prefix: 3, type: 'ipv4' },
  { network: '::', prefix: 96, type: 'ipv6' },
  { network: '64:ff9b::', prefix: 96, type: 'ipv6' },
  { network: '64:ff9b:1::', prefix: 48, type: 'ipv6' },
  { network: '100::', prefix: 64, type: 'ipv6' },
  { network: '2001::', prefix: 32, type: 'ipv6' },
  { network: '2001:db8::', prefix: 32, type: 'ipv6' },
  { network: '2002::', prefix: 16, type: 'ipv6' },
  { network: 'fc00::', prefix: 7, type: 'ipv6' },
  { network: 'fe80::', prefix: 10, type: 'ipv6' },
  { network: 'fec0::', prefix: 10, type: 'ipv6' },
  { network: 'ff00::', prefix: 8, type: 'ipv6' },
]

const blockedAddresses = buildBlockList(BLOCKED_RANGES)

// The socket connects to exactly the addresses validated here, so a DNS answer that changes between a
// check and the connection (rebinding) cannot reach a non-public host.
const publicOnlyAgent = new Agent({ connect: { lookup: lookupPublicAddresses } })

// Fetches an https resource from the public internet: every hop of a redirect chain is re-validated,
// non-public addresses are refused at connect time, the whole exchange is bounded by options.signal (by
// default DEFAULT_FETCH_TIMEOUT_MS; pass one signal to several calls to share a single deadline) and the
// body is cut at maxBytes. options.headers are added to (or override) the default User-Agent. Any failure
// yields null: callers treat the resource as unavailable.
export async function fetchPublicResource(
  url: URL,
  maxBytes: number,
  options: PublicFetchOptions = {},
): Promise<PublicResource | null> {
  try {
    return await fetchFollowingRedirects(
      url,
      { maxBytes, ...toRequestInit(options) },
      MAX_REDIRECTS,
    )
  } catch (error: unknown) {
    logger.warn({ err: error, host: url.hostname }, 'Public resource fetch failed')
    return null
  }
}

// Requests url with the same guards as fetchPublicResource but never follows nor reads the answer: returns
// the redirect target (whatever its scheme, it is not requested), or null when the answer is not a redirect.
export async function fetchRedirectLocation(
  url: URL,
  options: PublicFetchOptions = {},
): Promise<URL | null> {
  try {
    if (!isFetchableUrl(url)) return null
    const response = await requestPublicUrl(url, toRequestInit(options))
    await response.body?.cancel()
    const location = response.headers.get('location')
    if (!REDIRECT_STATUSES.has(response.status) || location === null) return null
    return URL.canParse(location, url) ? new URL(location, url) : null
  } catch (error: unknown) {
    logger.warn({ err: error, host: url.hostname }, 'Public redirect lookup failed')
    return null
  }
}

export function isBlockedAddress(address: string): boolean {
  const family = isIP(address)
  if (family === 0) return true
  return blockedAddresses.check(address, family === IPV4_FAMILY ? 'ipv4' : 'ipv6')
}

function buildBlockList(ranges: readonly BlockedRange[]): BlockList {
  const blockList = new BlockList()
  ranges.forEach((range) => {
    blockList.addSubnet(range.network, range.prefix, range.type)
  })
  return blockList
}

function lookupPublicAddresses(
  hostname: string,
  options: LookupOptions,
  callback: LookupCallback,
): void {
  lookup(hostname, { ...options, all: true }, (error, addresses) => {
    if (error) {
      callback(error, [])
      return
    }
    const [first] = addresses
    if (first === undefined || addresses.some((entry) => isBlockedAddress(entry.address))) {
      callback(new Error(BLOCKED_ADDRESS_ERROR), [])
      return
    }
    if (options.all === true) {
      callback(null, addresses)
      return
    }
    callback(null, first.address, first.family)
  })
}

interface PublicRequestInit {
  signal: AbortSignal
  headers: Record<string, string>
}

interface FetchBounds extends PublicRequestInit {
  maxBytes: number
}

function toRequestInit(options: PublicFetchOptions): PublicRequestInit {
  return {
    signal: options.signal ?? AbortSignal.timeout(DEFAULT_FETCH_TIMEOUT_MS),
    headers: { 'User-Agent': USER_AGENT, ...options.headers },
  }
}

async function fetchFollowingRedirects(
  url: URL,
  bounds: FetchBounds,
  remainingRedirects: number,
): Promise<PublicResource | null> {
  if (!isFetchableUrl(url)) return null

  const response = await requestPublicUrl(url, bounds)
  const location = response.headers.get('location')
  if (REDIRECT_STATUSES.has(response.status) && location !== null) {
    await response.body?.cancel()
    if (remainingRedirects === 0) return null
    return fetchFollowingRedirects(new URL(location, url), bounds, remainingRedirects - 1)
  }
  if (!response.ok || response.body === null) {
    await response.body?.cancel()
    return null
  }
  const { bytes, isTruncated } = await readCappedBody(response.body, bounds.maxBytes)
  if (bytes.length === 0) return null
  return { body: bytes, contentType: response.headers.get('content-type'), url, isTruncated }
}

async function requestPublicUrl(url: URL, init: PublicRequestInit): Promise<Response> {
  return fetch(url, {
    dispatcher: publicOnlyAgent,
    redirect: 'manual',
    signal: init.signal,
    headers: init.headers,
  })
}

function isFetchableUrl(url: URL): boolean {
  if (url.protocol !== FETCHABLE_PROTOCOL) return false
  const literalAddress = url.hostname.replace(/^\[(.*)\]$/, '$1')
  return isIP(literalAddress) === 0 || !isBlockedAddress(literalAddress)
}

async function readCappedBody(
  body: AsyncIterable<Uint8Array>,
  maxBytes: number,
): Promise<{ bytes: Buffer; isTruncated: boolean }> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of body) {
    chunks.push(Buffer.from(chunk))
    size += chunk.byteLength
    if (size > maxBytes)
      return { bytes: Buffer.concat(chunks).subarray(0, maxBytes), isTruncated: true }
  }
  return { bytes: Buffer.concat(chunks), isTruncated: false }
}
