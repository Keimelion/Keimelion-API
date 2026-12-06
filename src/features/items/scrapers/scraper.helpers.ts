import { z } from 'zod'
import { fetchPublicResource } from '../../../shared/utils/public-fetch.js'
import type { PublicFetchOptions } from '../../../shared/utils/public-fetch.js'
import { ScrapeOutcomes } from './scraper.types.js'
import type { ScrapedProduct, ScrapeResult } from './scraper.types.js'

export interface FetchedHtml {
  html: string
  url: URL
}

export type MetaTags = ReadonlyMap<string, string>

type JsonObject = Record<string, unknown>

export const EMPTY_PRODUCT: ScrapedProduct = {
  title: null,
  priceAmount: null,
  priceCurrency: null,
  imageUrl: null,
}

const MAX_HTML_BYTES = 1_000_000
const HTML_CONTENT_TYPES = ['text/html', 'application/xhtml+xml']
const HTTPS_PROTOCOL = 'https:'
const DEFAULT_CHARSET = 'utf-8'
const CHARSET_SNIFF_BYTES = 1024
const CONTENT_TYPE_CHARSET_REGEX = /;\s*charset\s*=\s*["']?([\w.:-]+)/i
const META_CHARSET_REGEX = /<meta\b[^>]*?\bcharset\s*=\s*["']?([\w.:-]+)/i
const META_TAG_START_REGEX = /<meta\b/gi
const SCRIPT_TAG_START_REGEX = /<script\b/gi
const SCRIPT_TAG_CLOSE_REGEX = /<\/script/gi
const TITLE_TAG_START_REGEX = /<title\b/i
const TITLE_TAG_CLOSE_REGEX = /<\/title/gi
const TAG_DELIMITER_REGEX = /[>"']/g
const TAG_END = '>'
// Only the attributes read below, each anchored on a literal name: the scan stays linear on hostile markup.
const ATTRIBUTE_REGEX =
  /\s(property|name|content|type)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/gi
const JSON_LD_MEDIA_TYPE = 'application/ld+json'
const JSON_LD_PRODUCT_TYPE = 'Product'
const MAX_JSON_LD_BLOCKS = 20
const MAX_JSON_LD_DEPTH = 5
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

const jsonLdTextSchema = z.string().trim().min(1).transform(decodeHtmlEntities)
const jsonLdPriceSchema = z.union([z.number(), z.string().trim().min(1)]).transform(String)
const jsonLdImageSchema = z.union([
  z.string(),
  z.object({ url: z.string() }).transform((image) => image.url),
  z.object({ contentUrl: z.string() }).transform((image) => image.contentUrl),
])
const jsonLdOfferSchema = z.object({
  price: jsonLdPriceSchema.nullable().catch(null),
  lowPrice: jsonLdPriceSchema.nullable().catch(null),
  priceCurrency: z.string().nullable().catch(null),
})
const jsonLdProductSchema = z.object({
  name: jsonLdTextSchema.nullable().catch(null),
  image: z
    .union([
      jsonLdImageSchema,
      z
        .array(jsonLdImageSchema)
        .nonempty()
        .transform(([first]) => first),
    ])
    .nullable()
    .catch(null),
  offers: z
    .union([
      jsonLdOfferSchema,
      z
        .array(jsonLdOfferSchema)
        .nonempty()
        .transform(([first]) => first),
    ])
    .nullable()
    .catch(null),
})

export function toScrapeResult(product: ScrapedProduct): ScrapeResult {
  const outcome = listFoundFields(product).length > 0 ? ScrapeOutcomes.OK : ScrapeOutcomes.EMPTY
  return { outcome, product, shopProductId: null }
}

export function toBlockedScrapeResult(shopProductId: string | null): ScrapeResult {
  return { outcome: ScrapeOutcomes.BLOCKED, product: EMPTY_PRODUCT, shopProductId }
}

export function listFoundFields(product: ScrapedProduct): (keyof ScrapedProduct)[] {
  return (Object.keys(product) as (keyof ScrapedProduct)[]).filter(
    (field) => product[field] !== null,
  )
}

// Never throws: a page that cannot be fetched, is not HTML or is empty yields null.
export async function fetchHtml(
  url: URL,
  options: PublicFetchOptions,
): Promise<FetchedHtml | null> {
  const page = await fetchPublicResource(url, MAX_HTML_BYTES, options)
  if (page === null || !isHtml(page.contentType)) return null
  return { html: decodeHtml(page.body, page.contentType), url: page.url }
}

export function parseMetaTags(html: string): MetaTags {
  const tags = new Map<string, string>()
  extractTags(html, META_TAG_START_REGEX)
    .map(parseAttributes)
    .forEach((attributes) => {
      const key = (attributes.get('property') ?? attributes.get('name'))?.toLowerCase()
      const content = attributes.get('content')?.trim()
      if (key === undefined || content === undefined || content === '' || tags.has(key)) return
      tags.set(key, decodeHtmlEntities(content))
    })
  return tags
}

export function parseTitleTag(html: string): string | null {
  const start = TITLE_TAG_START_REGEX.exec(html)
  if (start === null) return null
  const tagEnd = findTagEnd(html, start.index)
  if (tagEnd === null) return null
  const closeIndex = findClosingTag(html, tagEnd + 1, TITLE_TAG_CLOSE_REGEX)
  if (closeIndex === null) return null
  const title = decodeHtmlEntities(html.slice(tagEnd + 1, closeIndex)).trim()
  return title === '' ? null : title
}

// The first schema.org Product found in the page's JSON-LD blocks, at the top level, in an array, in an
// @graph or as a mainEntity. Never throws: invalid JSON and unexpected shapes are skipped field by field.
// The image URL is returned as written in the page: the caller resolves it against the page URL.
export function parseJsonLdProduct(html: string): ScrapedProduct | null {
  const node = extractJsonLdBlocks(html)
    .map(parseJson)
    .reduce<JsonObject | null>(
      (found, block) => found ?? findProductNode(block, MAX_JSON_LD_DEPTH),
      null,
    )
  if (node === null) return null

  const product = jsonLdProductSchema.safeParse(node)
  if (!product.success) return null
  const { name, image, offers } = product.data
  return {
    title: name,
    priceAmount: offers?.price ?? offers?.lowPrice ?? null,
    priceCurrency: offers?.priceCurrency ?? null,
    imageUrl: image ?? null,
  }
}

export function resolveHttpsUrl(url: string | null, base: URL): string | null {
  if (url === null || !URL.canParse(url, base)) return null
  const resolved = new URL(url, base)
  return resolved.protocol === HTTPS_PROTOCOL ? resolved.href : null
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

// Hand-written scan instead of a regex so a '>' inside a quoted value does not end the tag. Every
// character is visited at most once: the cost stays linear even on hostile markup with unbalanced quotes,
// and an unterminated quote ends the scan since no later tag can close.
function extractTags(html: string, tagStartRegex: RegExp): string[] {
  const tags: string[] = []
  const tagStarts = new RegExp(tagStartRegex)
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

// Same single pass as extractTags; a script body ends at the first '</script', as in browsers.
function extractJsonLdBlocks(html: string): string[] {
  const blocks: string[] = []
  const scriptStarts = new RegExp(SCRIPT_TAG_START_REGEX)
  let start = scriptStarts.exec(html)
  while (start !== null && blocks.length < MAX_JSON_LD_BLOCKS) {
    const tagEnd = findTagEnd(html, start.index)
    if (tagEnd === null) return blocks
    const closeIndex = findClosingTag(html, tagEnd + 1, SCRIPT_TAG_CLOSE_REGEX)
    if (closeIndex === null) return blocks
    if (isJsonLdScriptTag(html.slice(start.index, tagEnd + 1)))
      blocks.push(html.slice(tagEnd + 1, closeIndex))
    scriptStarts.lastIndex = closeIndex
    start = scriptStarts.exec(html)
  }
  return blocks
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

function findClosingTag(html: string, from: number, closingTagRegex: RegExp): number | null {
  const closingTags = new RegExp(closingTagRegex)
  closingTags.lastIndex = from
  return closingTags.exec(html)?.index ?? null
}

function isJsonLdScriptTag(tag: string): boolean {
  return parseAttributes(tag).get('type')?.trim().toLowerCase() === JSON_LD_MEDIA_TYPE
}

function parseAttributes(tag: string): Map<string, string> {
  return new Map(
    Array.from(tag.matchAll(ATTRIBUTE_REGEX), (match) => [
      (match[1] ?? '').toLowerCase(),
      match[2] ?? match[3] ?? match[4] ?? '',
    ]),
  )
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown
  } catch {
    return null
  }
}

function findProductNode(value: unknown, remainingDepth: number): JsonObject | null {
  if (remainingDepth === 0) return null
  if (Array.isArray(value)) return findProductNodeIn(value, remainingDepth - 1)
  if (!isJsonObject(value)) return null
  if (isProductNode(value)) return value
  return findProductNodeIn([value['@graph'], value.mainEntity], remainingDepth - 1)
}

function findProductNodeIn(values: unknown[], remainingDepth: number): JsonObject | null {
  return values.reduce<JsonObject | null>(
    (found, value) => found ?? findProductNode(value, remainingDepth),
    null,
  )
}

function isJsonObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isProductNode(node: JsonObject): boolean {
  const type = node['@type']
  return (
    type === JSON_LD_PRODUCT_TYPE || (Array.isArray(type) && type.includes(JSON_LD_PRODUCT_TYPE))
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
