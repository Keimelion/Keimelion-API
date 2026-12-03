import { env } from '../../config/env.js'
import { fetchPublicResource } from './public-fetch.js'

export interface ScrapedProductPage {
  title: string | null
  priceAmount: string | null
  priceCurrency: string | null
  image: Buffer | null
}

type MetaTags = ReadonlyMap<string, string>

const MAX_HTML_BYTES = 1_000_000
const HTML_CONTENT_TYPES = ['text/html', 'application/xhtml+xml']
const IMAGE_CONTENT_TYPE_PREFIX = 'image/'
const META_TAG_REGEX = /<meta\b[^>]*>/gi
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
  image: null,
}

// Reads the Open Graph product tags of a page and downloads its og:image. Never throws: a page that
// cannot be fetched or parsed yields empty fields.
export async function scrapeProductPage(url: URL): Promise<ScrapedProductPage> {
  const page = await fetchPublicResource(url, MAX_HTML_BYTES)
  if (page === null || !isHtml(page.contentType)) return EMPTY_PAGE

  const tags = parseMetaTags(page.body.toString('utf8'))
  return {
    title: tags.get('og:title') ?? null,
    priceAmount: tags.get('og:price:amount') ?? tags.get('product:price:amount') ?? null,
    priceCurrency: tags.get('og:price:currency') ?? tags.get('product:price:currency') ?? null,
    image: await downloadImage(
      tags.get('og:image:secure_url') ?? tags.get('og:image') ?? null,
      page.url,
    ),
  }
}

function isHtml(contentType: string | null): boolean {
  if (contentType === null) return true
  const mediaType = contentType.split(';')[0]?.trim().toLowerCase() ?? ''
  return HTML_CONTENT_TYPES.includes(mediaType)
}

function parseMetaTags(html: string): MetaTags {
  const tags = new Map<string, string>()
  Array.from(html.matchAll(META_TAG_REGEX), (match) => parseAttributes(match[0])).forEach(
    (attributes) => {
      const key = (attributes.get('property') ?? attributes.get('name'))?.toLowerCase()
      const content = attributes.get('content')?.trim()
      if (key === undefined || content === undefined || content === '' || tags.has(key)) return
      tags.set(key, decodeHtmlEntities(content))
    },
  )
  return tags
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

async function downloadImage(imageUrl: string | null, pageUrl: URL): Promise<Buffer | null> {
  if (imageUrl === null || !URL.canParse(imageUrl, pageUrl)) return null

  const image = await fetchPublicResource(new URL(imageUrl, pageUrl), env.UPLOADS_MAX_SIZE_BYTES)
  if (image === null || image.isTruncated) return null
  if (!image.contentType?.toLowerCase().startsWith(IMAGE_CONTENT_TYPE_PREFIX)) return null
  return image.body
}
