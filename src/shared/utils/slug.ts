import { randomInt } from 'node:crypto'
import slugify from 'slugify'

const LIST_SHARE_CODE_LENGTH = 8
// No 0/o, 1/l/i: a share code may be read aloud or typed from a printed card.
const LIST_SHARE_CODE_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789'

export function buildListShareCode(): string {
  return Array.from(
    { length: LIST_SHARE_CODE_LENGTH },
    () => LIST_SHARE_CODE_ALPHABET[randomInt(0, LIST_SHARE_CODE_ALPHABET.length)] ?? '',
  ).join('')
}

export function buildSlugFromName(name: string): string {
  return slugify(name, { lower: true, strict: true, trim: true })
}

export function normalizeTagSlugs(names: string[]): string[] | null {
  const slugs: string[] = []
  for (const name of names) {
    const slug = buildSlugFromName(name)
    if (slug.length === 0) return null
    slugs.push(slug)
  }
  return Array.from(new Set(slugs))
}
