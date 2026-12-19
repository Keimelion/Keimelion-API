import { HttpStatus } from '@keimelion/sdk/enums'
import type { Locale } from '@keimelion/sdk/enums'
import { env } from '../../config/env.js'
import { findPublishedListsOwnedBy, findUserById } from './public-inspiration-lists.repository.js'
import { toInspirationListSummary } from './public-inspiration-lists.mapper.js'
import { isActiveAccount } from '../../shared/types/user.js'
import type { ServiceResult } from '../../shared/types/service.js'
import type { InspirationListSummary } from './public-inspiration-lists.mapper.js'

const MAX_INSPIRATION_LISTS = 24

export async function listInspirationLists(
  locale: Locale,
): Promise<ServiceResult<{ lists: InspirationListSummary[] }>> {
  const lists = await findInspirationLists(locale)
  return { data: { lists }, httpStatus: HttpStatus.OK }
}

async function findInspirationLists(locale: Locale): Promise<InspirationListSummary[]> {
  const ownerUserId = env.INSPIRATION_OWNER_USER_ID
  if (ownerUserId === null) return []
  const owner = await findUserById(ownerUserId)
  if (!isActiveAccount(owner)) return []
  const rows = await findPublishedListsOwnedBy(ownerUserId, MAX_INSPIRATION_LISTS)
  return rows.map((row) => toInspirationListSummary(row, locale))
}
