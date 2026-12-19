import { resolveShopUrlStrategy } from './affiliate.registry.js'
import type { ItemSourceWithShop } from '../../shared/types/item.js'

const AFFILIATE_URL_PROTOCOL = 'https:'
const REDIRECTABLE_URL_PROTOCOLS: ReadonlySet<string> = new Set(['http:', 'https:'])

export interface ItemSourceDestination {
  url: string
  isAffiliated: boolean
}

export interface SourceUrlFields {
  sourceUrl: string | null
  originalUrl: string | null
  affiliateUrl: null
}

export interface SubmittedSourceUrlFields extends SourceUrlFields {
  sourceUrl: string
  originalUrl: string
}

// The affiliate URL is reset on every URL write: the generation job rebuilds it out of band.
export function buildSourceUrlFields(
  submittedUrl: string,
  shopSlug: string | null,
): SubmittedSourceUrlFields
export function buildSourceUrlFields(
  submittedUrl: string | null,
  shopSlug: string | null,
): SourceUrlFields
export function buildSourceUrlFields(
  submittedUrl: string | null,
  shopSlug: string | null,
): SourceUrlFields {
  return {
    sourceUrl: submittedUrl === null ? null : normalizeSourceUrl(submittedUrl, shopSlug),
    originalUrl: submittedUrl,
    affiliateUrl: null,
  }
}

export function normalizeSourceUrl(sourceUrl: string, shopSlug: string | null): string {
  const { normalize } = resolveShopUrlStrategy(shopSlug)
  return normalize(new URL(sourceUrl)).href
}

export async function generateAffiliateUrl(
  sourceUrl: string,
  shopSlug: string,
): Promise<string | null> {
  const { buildAffiliateUrl } = resolveShopUrlStrategy(shopSlug)
  if (buildAffiliateUrl === null) return null

  const affiliateUrl = await buildAffiliateUrl(sourceUrl)
  if (affiliateUrl === null) return null
  if (!isHttpsUrl(affiliateUrl)) throw new Error('affiliate_url_not_https')
  return affiliateUrl
}

// The affiliate link replaces the source URL only while the shop is affiliated; a stored URL that
// is not http(s) is never returned, so it can be used as a redirect target.
export function resolveItemSourceDestination(
  source: ItemSourceWithShop,
): ItemSourceDestination | null {
  const sourceUrl = toRedirectableUrl(source.sourceUrl)
  if (sourceUrl === null) return null

  const affiliateUrl =
    source.shop?.isAffiliated === true ? toRedirectableUrl(source.affiliateUrl) : null
  if (affiliateUrl === null) return { url: sourceUrl, isAffiliated: false }
  return { url: affiliateUrl, isAffiliated: true }
}

function isHttpsUrl(url: string): boolean {
  return URL.canParse(url) && new URL(url).protocol === AFFILIATE_URL_PROTOCOL
}

function toRedirectableUrl(url: string | null): string | null {
  if (url === null || !URL.canParse(url)) return null
  const parsedUrl = new URL(url)
  return REDIRECTABLE_URL_PROTOCOLS.has(parsedUrl.protocol) ? parsedUrl.href : null
}
