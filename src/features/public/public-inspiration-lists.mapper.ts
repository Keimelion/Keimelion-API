import type { Locale } from '@keimelion/sdk/enums'
import type { InspirationListSummaryParsed } from '@keimelion/sdk/schemas'
import { findInspirationCreator, toPublicUserDetail } from '../../shared/types/list.js'
import type { InspirationListRow } from '../../shared/types/list.js'
import { toOccasionTypeSummary } from '../../shared/types/occasion-type.js'
import { toImageDetail } from '../uploads/images.mapper.js'

export type InspirationListSummary = InspirationListSummaryParsed

export function toInspirationListSummary(
  row: InspirationListRow,
  locale: Locale,
): InspirationListSummary {
  const cover = row.listItems.find((listItem) => listItem.item.image !== null)?.item.image ?? null
  const creator = findInspirationCreator(row)
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    description: row.description ?? null,
    personalNote: row.personalNote ?? null,
    creator: creator ? toPublicUserDetail(creator) : null,
    occasionType: row.occasionType ? toOccasionTypeSummary(row.occasionType, locale) : null,
    itemCount: row.listItems.length,
    cover: cover ? toImageDetail(cover) : null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  }
}
