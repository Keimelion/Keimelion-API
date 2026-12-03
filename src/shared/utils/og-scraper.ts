import { env } from '../../config/env.js'
import { fetchPublicResource } from './public-fetch.js'

export interface ScrapedProductPage {
  title: string | null
  priceAmount: string | null
  priceCurrency: string | null
  imageUrl: string | null
}

type MetaTags = ReadonlyMap<string, string>

const MAX_HTML_BYTES = 1_000_000
const SCRAPE_TIMEOUT_MS = 8000
const HTML_CONTENT_TYPES = ['text/html', 'application/xhtml+xml']
const IMAGE_CONTENT_TYPE_PREFIX = 'image/'
const HTTPS_PROTOCOL = 'https:'
const DEFAULT_CHARSET = 'utf-8'
const CHARSET_SNIFF_BYTES = 1024
const CONTENT_TYPE_CHARSET_REGEX = /;\s*charset\s*=\s*["']?([\w.:-]+)/i
const META_CHARSET_REGEX = /<meta\b[^>]*?\bcharset\s*=\s*["']?([\w.:-]+)/i
const META_TAG_START_REGEX = /<meta\b/gi
const TAG_DELIMITER_REGEX = /[>"']/g
const TAG_END = '>'
// Only the attributes read below, each anchored on a literal name: the scan stays linear on hostile markup.
const ATTRIBUTE_REGEX = /\s(property|name|content)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/gi
const NAMED_ENTITIES: Readonly<Record<string, string>> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
}
const ENTITY_REGEX = /&(#x[\da-f]+|#\d+|[a-z]+);/gi
const HEXADECIMAL_RADIX = 16
const DECIMAL_RADIX = 10
const MAX_CODE_POINT = 0x10ffff

const EMPTY_PAGE: ScrapedProductPage = {
  title: null,
  priceAmount: null,
  priceCurrency: null,
  imageUrl: null,
}

// Reads the Open Graph product tags of a page. The og:image is returned as an absolute https URL, not
// downloaded: downloadPublicImage fetches it when the item is created. Never throws: a page that cannot
// be fetched or parsed yields empty fields.
export async function scrapeProductPage(url: URL): Promise<ScrapedProductPage> {
  const page = await fetchPublicResource(
    url,
    MAX_HTML_BYTES,
    AbortSignal.timeout(SCRAPE_TIMEOUT_MS),
  )
  if (page === null || !isHtml(page.contentType)) return EMPTY_PAGE

  const tags = parseMetaTags(decodeHtml(page.body, page.contentType))
  const imageUrl = tags.get('og:image:secure_url') ?? tags.get('og:image') ?? null
  return {
    title: tags.get('og:title') ?? null,
    priceAmount: tags.get('og:price:amount') ?? tags.get('product:price:amount') ?? null,
    priceCurrency: tags.get('og:price:currency') ?? tags.get('product:price:currency') ?? null,
    imageUrl: resolveHttpsUrl(imageUrl, page.url),
  }
}

// Downloads a remote image through the same guarded fetcher as the pages (SSRF guard, redirects, upload
// size cap). Never throws: anything that is not an image within the cap yields null.
export async function downloadPublicImage(url: URL): Promise<Buffer | null> {
  const image = await fetchPublicResource(
    url,
    env.UPLOADS_MAX_SIZE_BYTES,
    AbortSignal.timeout(SCRAPE_TIMEOUT_MS),
  )
  if (image === null || image.isTruncated) return null
  if (!image.contentType?.toLowerCase().startsWith(IMAGE_CONTENT_TYPE_PREFIX)) return null
  return image.body
}

function isHtml(contentType: string | null): boolean {
  if (contentType === null) return true
  const mediaType = contentType.split(';')[0]?.trim().toLowerCase() ?? ''
  return HTML_CONTENT_TYPES.includes(mediaType)
}

// Header charset first, then a <meta charset> or http-equiv in the first bytes, as browsers do.
function decodeHtml(body: Buffer, contentType: string | null): string {
  const sniffed = body.subarray(0, CHARSET_SNIFF_BYTES).toString('latin1')
  const charset =
    CONTENT_TYPE_CHARSET_REGEX.exec(contentType ?? '')?.[1] ??
    META_CHARSET_REGEX.exec(sniffed)?.[1] ??
    DEFAULT_CHARSET
  return createDecoder(charset).decode(body)
}

function createDecoder(charset: string): TextDecoder {
  try {
    return new TextDecoder(charset)
  } catch {
    return new TextDecoder(DEFAULT_CHARSET)
  }
}

function parseMetaTags(html: string): MetaTags {
  const tags = new Map<string, string>()
  extractMetaTags(html)
    .map(parseAttributes)
    .forEach((attributes) => {
      const key = (attributes.get('property') ?? attributes.get('name'))?.toLowerCase()
      const content = attributes.get('content')?.trim()
      if (key === undefined || content === undefined || content === '' || tags.has(key)) return
      tags.set(key, decodeHtmlEntities(content))
    })
  return tags
}

// Hand-written scan instead of a regex so a '>' inside a quoted value does not end the tag. Every
// character is visited at most once: the cost stays linear even on hostile markup with unbalanced quotes,
// and an unterminated quote ends the scan since no later tag can close.
function extractMetaTags(html: string): string[] {
  const tags: string[] = []
  const tagStarts = new RegExp(META_TAG_START_REGEX)
  let start = tagStarts.exec(html)
  while (start !== null) {
    const end = findTagEnd(html, start.index)
    if (end === null) return tags
    tags.push(html.slice(start.index, end + 1))
    tagStarts.lastIndex = end + 1
    start = tagStarts.exec(html)
  }
  return tags
}

function findTagEnd(html: string, from: number): number | null {
  const delimiters = new RegExp(TAG_DELIMITER_REGEX)
  delimiters.lastIndex = from
  let delimiter = delimiters.exec(html)
  while (delimiter !== null && delimiter[0] !== TAG_END) {
    const closingQuote = html.indexOf(delimiter[0], delimiter.index + 1)
    if (closingQuote === -1) return null
    delimiters.lastIndex = closingQuote + 1
    delimiter = delimiters.exec(html)
  }
  return delimiter?.index ?? null
}

function parseAttributes(tag: string): Map<string, string> {
  return new Map(
    Array.from(tag.matchAll(ATTRIBUTE_REGEX), (match) => [
      (match[1] ?? '').toLowerCase(),
      match[2] ?? match[3] ?? match[4] ?? '',
    ]),
  )
}

function decodeHtmlEntities(value: string): string {
  return value.replace(ENTITY_REGEX, (entity, name: string) => decodeEntity(name) ?? entity)
}

function decodeEntity(name: string): string | null {
  const lowerName = name.toLowerCase()
  if (lowerName.startsWith('#x'))
    return fromCodePoint(Number.parseInt(lowerName.slice(2), HEXADECIMAL_RADIX))
  if (lowerName.startsWith('#'))
    return fromCodePoint(Number.parseInt(lowerName.slice(1), DECIMAL_RADIX))
  return NAMED_ENTITIES[lowerName] ?? null
}

function fromCodePoint(codePoint: number): string | null {
  if (!Number.isInteger(codePoint) || codePoint < 0 || codePoint > MAX_CODE_POINT) return null
  return String.fromCodePoint(codePoint)
}

function resolveHttpsUrl(url: string | null, base: URL): string | null {
  if (url === null || !URL.canParse(url, base)) return null
  const resolved = new URL(url, base)
  return resolved.protocol === HTTPS_PROTOCOL ? resolved.href : null
}
