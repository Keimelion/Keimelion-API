import { HttpStatus } from '@keimelion/sdk/enums'
import type { Locale } from '@keimelion/sdk/enums'
import { findInspirationLists } from './public-inspiration-lists.repository.js'
import { toInspirationListSummary } from './public-inspiration-lists.mapper.js'
import type { ServiceResult } from '../../shared/types/service.js'
import type { InspirationListSummary } from './public-inspiration-lists.mapper.js'

export async function listInspirationLists(
  locale: Locale,
): Promise<ServiceResult<{ lists: InspirationListSummary[] }>> {
  const rows = await findInspirationLists()
  return {
    data: { lists: rows.map((row) => toInspirationListSummary(row, locale)) },
    httpStatus: HttpStatus.OK,
  }
}
