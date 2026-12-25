import { z } from 'zod'

export const MAX_SHOP_HOSTNAME_LENGTH = 253
const ASCII_HOSTNAME_REGEX =
  /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*$/

// The stored form of a shop domain: shop writes and the catalog `shop` filter share it, so that any
// spelling of a domain (URL, uppercase, leading www.) finds the shop.
export const shopHostnameSchema = z
  .string()
  .trim()
  .transform(normalizeShopHostname)
  .pipe(
    z
      .string()
      .max(MAX_SHOP_HOSTNAME_LENGTH)
      .regex(
        ASCII_HOSTNAME_REGEX,
        'domain must be a valid hostname (lowercase letters, digits, dots, and dashes)',
      ),
  )

export type ShopHostnameInput = z.input<typeof shopHostnameSchema>
export type ShopHostnameParsed = z.output<typeof shopHostnameSchema>

function normalizeShopHostname(value: string): string {
  const lowered = value.toLowerCase()
  const withProtocol =
    lowered.startsWith('http://') || lowered.startsWith('https://') ? lowered : `https://${lowered}`
  return extractHostname(withProtocol, lowered)
    .replace(/\/$/, '')
    .replace(/^www\./, '')
}

function extractHostname(url: string, fallback: string): string {
  try {
    return new URL(url).hostname
  } catch {
    return fallback
  }
}
