import { db } from '../../db/client.js'
import { ErrorCode, HttpStatus } from '@keimelion/sdk/enums'
import type { Locale } from '@keimelion/sdk/enums'
import type {
  ListsGetItemsResponseParsed,
  ListsReorderItemsRequestParsed,
} from '@keimelion/sdk/schemas'
import { serviceError } from '../../shared/utils/response.js'
import { toContributorListItemDetail } from '../../shared/types/list.js'
import type { ServiceResult } from '../../shared/types/service.js'
import {
  findListItemsWithAddedBy,
  lockListItemIds,
  updateListItemSortOrders,
} from './lists.repository.js'

export async function getContributorListItems(
  listId: string,
  locale: Locale,
): Promise<ServiceResult<ListsGetItemsResponseParsed>> {
  const rows = await findListItemsWithAddedBy(listId)
  return {
    data: { items: rows.map((row) => toContributorListItemDetail(row, locale)) },
    httpStatus: HttpStatus.OK,
  }
}

export async function reorderListItems(
  listId: string,
  input: ListsReorderItemsRequestParsed,
): Promise<ServiceResult<null>> {
  const isReordered = await db.transaction(async (tx) => {
    const currentIds = await lockListItemIds(listId, tx)
    if (!isSameIdSet(currentIds, input.listItemIds)) return false
    await updateListItemSortOrders(listId, input.listItemIds, tx)
    return true
  })
  if (!isReordered) return serviceError(ErrorCode.LIST_ITEMS_ORDER_MISMATCH)
  return { data: null, httpStatus: HttpStatus.NO_CONTENT }
}

function isSameIdSet(currentIds: readonly string[], requestedIds: readonly string[]): boolean {
  if (currentIds.length !== requestedIds.length) return false
  const current = new Set(currentIds)
  return requestedIds.every((id) => current.has(id))
}
