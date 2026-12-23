import type { Locale } from '@keimelion/sdk/enums'
import type { InspirationListSummaryParsed } from '@keimelion/sdk/schemas'
import {
  INSPIRATION_LIST_FALLBACK_LANGUAGE,
  findInspirationCreator,
  toPublicUserDetail,
} from '../../shared/types/list.js'
import type { InspirationListRow } from '../../shared/types/list.js'
import { toOccasionTypeSummary } from '../../shared/types/occasion-type.js'
import type { Image } from '../../db/entities/images/images.schema.js'
import { toImageDetail } from '../uploads/images.mapper.js'

export type InspirationListSummary = InspirationListSummaryParsed

export function toInspirationListSummary(
  row: InspirationListRow,
  locale: Locale,
): InspirationListSummary {
  const cover = row.coverImage ?? findFirstGiftPhoto(row)
  const creator = findInspirationCreator(row)
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    description: row.description ?? null,
    personalNote: row.personalNote ?? null,
    // Never reached on a published list: the database requires its language.
    language: row.language ?? INSPIRATION_LIST_FALLBACK_LANGUAGE,
    creator: creator ? toPublicUserDetail(creator) : null,
    occasionType: row.occasionType ? toOccasionTypeSummary(row.occasionType, locale) : null,
    itemCount: row.listItems.length,
    cover: cover ? toImageDetail(cover) : null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  }
}

function findFirstGiftPhoto(row: InspirationListRow): Image | null {
  return row.listItems.find((listItem) => listItem.item.image !== null)?.item.image ?? null
}
