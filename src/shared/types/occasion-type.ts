import type {
  OccasionType,
  OccasionTypeTranslation,
} from '../../db/entities/occasion-types/occasion-types.schema.js'
import { DEFAULT_LOCALE } from '@keimelion/sdk/enums'
import type { Locale } from '@keimelion/sdk/enums'
import type {
  AdminOccasionTypeDetailParsed,
  OccasionTypeSummaryParsed,
} from '@keimelion/sdk/schemas'

export type OccasionTypeDetail = Omit<AdminOccasionTypeDetailParsed, 'translations'>

export interface OccasionTypeRowWithTranslations extends OccasionType {
  translations: OccasionTypeTranslation[]
}

export interface OccasionTypeTranslationWrite {
  locale: Locale
  label: string
}

export interface OccasionTypeWrite {
  slug: string
  emoji: string | null
  sortOrder: number
  isActive: boolean
  translations: OccasionTypeTranslationWrite[]
}

export function toOccasionTypeDetail(row: OccasionType): OccasionTypeDetail {
  return {
    id: row.id,
    slug: row.slug,
    emoji: row.emoji ?? null,
    sortOrder: row.sortOrder,
    isActive: row.isActive,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  }
}

export function toOccasionTypeSummary(
  row: OccasionTypeRowWithTranslations,
  locale: Locale,
): OccasionTypeSummaryParsed {
  return {
    id: row.id,
    slug: row.slug,
    label: resolveOccasionTypeLabel(row.translations, locale),
    emoji: row.emoji ?? null,
  }
}

// No fallback to another language: a page must not show a paragraph its visitor did not ask for.
export function resolveOccasionTypeIntro(
  translations: readonly OccasionTypeTranslation[],
  locale: Locale,
): string | null {
  return translations.find((translation) => translation.locale === locale)?.intro ?? null
}

function resolveOccasionTypeLabel(
  translations: readonly OccasionTypeTranslation[],
  locale: Locale,
): string {
  const match = translations.find((translation) => translation.locale === locale)
  if (match) return match.label
  const fallback = translations.find((translation) => translation.locale === DEFAULT_LOCALE)
  return fallback?.label ?? ''
}
