import { buildPaginatedResponse } from '../../shared/utils/pagination.js'
import { ErrorCode, HttpStatus } from '@keimelion/sdk/enums'
import type { Locale } from '@keimelion/sdk/enums'
import { MAX_CATALOG_TAGS } from '@keimelion/sdk/schemas'
import type {
  CatalogItemDetailParsed,
  ItemsListQueryParsed,
  PaginatedResponse,
  TagSummaryParsed,
} from '@keimelion/sdk/schemas'
import { serviceError } from '../../shared/utils/response.js'
import {
  countCatalogItems,
  findCatalogItemById,
  findCatalogItems,
  findCatalogTags,
  findListsHoldingItems,
} from './items.repository.js'
import type { CatalogItemRow } from './items.repository.js'
import { toItemWithSources } from '../../shared/types/item.js'
import type { ServiceResult } from '../../shared/types/service.js'

export async function listItems(
  query: ItemsListQueryParsed,
  locale: Locale,
  userId: string | null,
): Promise<ServiceResult<PaginatedResponse<CatalogItemDetailParsed>>> {
  const [rows, total] = await Promise.all([findCatalogItems(query), countCatalogItems(query)])
  const listIdsByItemId = await findListIdsByItemId(userId, rows)

  return {
    data: buildPaginatedResponse(
      rows.map((row) => toCatalogItem(row, locale, listIdsByItemId)),
      query,
      total,
    ),
    httpStatus: HttpStatus.OK,
  }
}

export async function getItemById(
  id: string,
  locale: Locale,
  userId: string | null,
): Promise<ServiceResult<{ item: CatalogItemDetailParsed }>> {
  const row = await findCatalogItemById(id)
  if (!row) return serviceError(ErrorCode.NOT_FOUND)

  const listIdsByItemId = await findListIdsByItemId(userId, [row])
  return {
    data: { item: toCatalogItem(row, locale, listIdsByItemId) },
    httpStatus: HttpStatus.OK,
  }
}

export async function listCatalogTags(): Promise<ServiceResult<{ tags: TagSummaryParsed[] }>> {
  return { data: { tags: await findCatalogTags(MAX_CATALOG_TAGS) }, httpStatus: HttpStatus.OK }
}

async function findListIdsByItemId(
  userId: string | null,
  rows: readonly CatalogItemRow[],
): Promise<Map<string, string[]>> {
  const listIdsByItemId = new Map<string, string[]>()
  if (userId === null || rows.length === 0) return listIdsByItemId

  const memberships = await findListsHoldingItems(
    userId,
    rows.map((row) => row.id),
  )
  for (const { itemId, listId } of memberships) {
    listIdsByItemId.set(itemId, [...(listIdsByItemId.get(itemId) ?? []), listId])
  }
  return listIdsByItemId
}

function toCatalogItem(
  row: CatalogItemRow,
  locale: Locale,
  listIdsByItemId: Map<string, string[]>,
): CatalogItemDetailParsed {
  return {
    ...toItemWithSources(row, locale),
    inMyListIds: listIdsByItemId.get(row.id) ?? [],
    trendingScore: row.trendingScore,
  }
}
