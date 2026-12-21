import type { Locale } from '@keimelion/sdk/enums'
import type {
  InspirationListSummaryParsed,
  InspirationOccasionSummaryParsed,
} from '@keimelion/sdk/schemas'
import { toListOverview } from '../../shared/types/list.js'
import type { InspirationListRow } from '../../shared/types/list.js'
import {
  resolveOccasionTypeIntro,
  toOccasionTypeSummary,
} from '../../shared/types/occasion-type.js'
import type { OccasionTypeRowWithTranslations } from '../../shared/types/occasion-type.js'
import { toTagPublic } from '../../shared/types/tag.js'
import type { PublishedListsOfOccasion } from './public-inspiration-lists.repository.js'

export type InspirationListSummary = InspirationListSummaryParsed

export type InspirationOccasionSummary = InspirationOccasionSummaryParsed

export function toInspirationListSummary(
  row: InspirationListRow,
  locale: Locale,
): InspirationListSummary {
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    description: row.description ?? null,
    tags: row.listTags.map((link) => toTagPublic(link.tag)),
    createdAt: row.createdAt,
    ...toListOverview(row, locale),
  }
}

export function toInspirationOccasionSummary(
  occasionType: OccasionTypeRowWithTranslations,
  publishedLists: PublishedListsOfOccasion | undefined,
  locale: Locale,
): InspirationOccasionSummary {
  return {
    ...toOccasionTypeSummary(occasionType, locale),
    intro: resolveOccasionTypeIntro(occasionType.translations, locale),
    listCount: publishedLists?.listCount ?? 0,
    updatedAt: publishedLists?.updatedAt ?? null,
  }
}
