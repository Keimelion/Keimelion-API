import { HttpStatus } from '@keimelion/sdk/enums'
import type { Locale } from '@keimelion/sdk/enums'
import type { InspirationListsListQueryParsed } from '@keimelion/sdk/schemas'
import { env } from '../../config/env.js'
import {
  findActiveOccasionTypesWithTranslations,
  findPublishedListBySlug,
  findPublishedListsOwnedBy,
  findUserById,
  summarizePublishedListsByOccasion,
} from './public-inspiration-lists.repository.js'
import {
  toInspirationListSummary,
  toInspirationOccasionSummary,
} from './public-inspiration-lists.mapper.js'
import { isActiveAccount } from '../../shared/types/user.js'
import type { ServiceResult } from '../../shared/types/service.js'
import type {
  InspirationListSummary,
  InspirationOccasionSummary,
} from './public-inspiration-lists.mapper.js'

const MAX_INSPIRATION_LISTS = 100

export async function listInspirationLists(
  query: InspirationListsListQueryParsed,
  locale: Locale,
): Promise<ServiceResult<{ lists: InspirationListSummary[] }>> {
  const ownerUserId = await findActiveInspirationOwnerId()
  if (ownerUserId === null) return { data: { lists: [] }, httpStatus: HttpStatus.OK }
  const rows = await findPublishedListsOwnedBy(ownerUserId, {
    occasionSlug: query.occasion,
    limit: MAX_INSPIRATION_LISTS,
  })
  return {
    data: { lists: rows.map((row) => toInspirationListSummary(row, locale)) },
    httpStatus: HttpStatus.OK,
  }
}

export async function listInspirationOccasions(
  locale: Locale,
): Promise<ServiceResult<{ occasions: InspirationOccasionSummary[] }>> {
  const ownerUserId = await findActiveInspirationOwnerId()
  const [occasionTypes, publishedLists] = await Promise.all([
    findActiveOccasionTypesWithTranslations(),
    ownerUserId === null ? [] : summarizePublishedListsByOccasion(ownerUserId),
  ])
  const publishedByOccasionId = new Map(
    publishedLists.map((published) => [published.occasionTypeId, published]),
  )
  return {
    data: {
      occasions: occasionTypes.map((occasionType) =>
        toInspirationOccasionSummary(
          occasionType,
          publishedByOccasionId.get(occasionType.id),
          locale,
        ),
      ),
    },
    httpStatus: HttpStatus.OK,
  }
}

export async function getFeaturedInspirationList(
  locale: Locale,
): Promise<ServiceResult<{ list: InspirationListSummary | null }>> {
  const row = await findFeaturedList()
  return {
    data: { list: row ? toInspirationListSummary(row, locale) : null },
    httpStatus: HttpStatus.OK,
  }
}

async function findFeaturedList(): ReturnType<typeof findPublishedListBySlug> {
  const slug = env.INSPIRATION_FEATURED_SLUG
  if (slug === null) return undefined
  const ownerUserId = await findActiveInspirationOwnerId()
  if (ownerUserId === null) return undefined
  return findPublishedListBySlug(ownerUserId, slug)
}

async function findActiveInspirationOwnerId(): Promise<string | null> {
  const ownerUserId = env.INSPIRATION_OWNER_USER_ID
  if (ownerUserId === null) return null
  const owner = await findUserById(ownerUserId)
  return isActiveAccount(owner) ? ownerUserId : null
}
