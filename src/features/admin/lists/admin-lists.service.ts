import { db } from '../../../db/client.js'
import type { DbTransaction } from '../../../db/client.js'
import { buildPaginatedResponse } from '../../../shared/utils/pagination.js'
import { ErrorCode, HttpStatus, UserRoles } from '@keimelion/sdk/enums'
import type { Locale, SupportedCurrency } from '@keimelion/sdk/enums'
import { DEFAULT_DISPLAY_CURRENCY } from '@keimelion/sdk/schemas'
import type {
  AdminListsUpdateRequestParsed,
  PaginatedResponse,
  PaginationQueryParsed,
} from '@keimelion/sdk/schemas'
import { serviceError } from '../../../shared/utils/response.js'
import { logger } from '../../../shared/utils/logger.js'
import { runWrite, buildChanges } from '../../../shared/utils/admin-write.js'
import { normalizeTagSlugs } from '../../../shared/utils/slug.js'
import { pickDefined } from '../../../shared/utils/partial-update.js'
import {
  buildListUpdatePatch,
  findListWithOwner,
  updateList,
  deleteList,
} from '../../../db/entities/lists/lists.repository.js'
import { upsertTagsBySlugs } from '../../../db/entities/tags/tags.repository.js'
import { replaceListTags } from '../../../db/entities/list-tags/list-tags.repository.js'
import {
  findAllListsWithOwner,
  countLists,
  findAdminListById,
  findAdminListByIdWithOwner,
  findListAggregatesByIds,
  findListIdsByOwnerUserId,
  lockListOwner,
  hasListReservations,
  setListLanguageIfMissing,
} from './admin-lists.repository.js'
import {
  countListItemsByListId,
  findListItemAverages,
  findListItemsByListIdPaged,
} from './admin-list-items.repository.js'
import { toAdminListDetail } from './admin-lists.mapper.js'
import { toAdminListItemResponse } from './admin-list-items.mapper.js'
import { AdminAction } from '../admin.enums.js'
import type { List } from '../../../db/entities/lists/lists.schema.js'
import type { UpdateListFields } from '../../../db/entities/lists/lists.repository.js'
import type { AdminListAggregate, AdminListDetail } from './admin-lists.mapper.js'
import type { AdminListItemResponse } from './admin-list-items.mapper.js'
import type { ServiceResult } from '../../../shared/types/service.js'
import type { ListListsInput } from './endpoints/list.js'
import { INSPIRATION_LIST_FALLBACK_LANGUAGE } from '../../../shared/types/list.js'
import type { ListRowWithOwner } from '../../../shared/types/list.js'
import {
  cleanupReplacedImage,
  processOptionalImage,
  resolveCurrentImage,
  rollbackImage,
  runWithImageRollback,
} from '../../uploads/images.service.js'
import type { ListOwnerAccount } from './admin-lists.repository.js'

const ADMIN_LIST_UPDATE_CONTEXT = 'admin.update_list'
const REDACTED_LOG_FIELDS = new Set(['title', 'description', 'eventDate', 'personalNote'])

export interface UpdateListInput extends Omit<AdminListsUpdateRequestParsed, 'clearCoverImage'> {
  coverBuffer: Buffer | null
  clearCoverImage: boolean
}

interface ListUpdateWrite {
  existingRow: ListRowWithOwner
  fieldPatch: UpdateListFields
  tagSlugs: string[] | null
}

type ListUpdateWriteResult = { list: List } | { refusal: ErrorCode }

export async function listLists(
  input: ListListsInput,
): Promise<ServiceResult<PaginatedResponse<AdminListDetail>>> {
  const ownerListIds = input.ownerUserId
    ? await findListIdsByOwnerUserId(input.ownerUserId)
    : undefined
  if (ownerListIds?.length === 0) {
    return { data: buildPaginatedResponse([], input, 0), httpStatus: HttpStatus.OK }
  }

  const filters = { sort: input.sort, genericFilters: input.genericFilters, ownerListIds }
  const [rows, total] = await Promise.all([
    findAllListsWithOwner(input, filters),
    countLists(filters),
  ])

  const aggregates = await buildAggregateMap(
    rows.map((row) => row.id),
    input.currency,
  )

  return {
    data: buildPaginatedResponse(
      rows.map((row) => toAdminListDetail(row, input.currency, aggregates.get(row.id))),
      input,
      total,
    ),
    httpStatus: HttpStatus.OK,
  }
}

export async function getListById(
  id: string,
  displayCurrency: SupportedCurrency,
): Promise<ServiceResult<{ list: AdminListDetail }>> {
  const row = await findAdminListByIdWithOwner(id)
  if (!row) return serviceError(ErrorCode.NOT_FOUND)

  const aggregates = await buildAggregateMap([row.id], displayCurrency)

  return {
    data: { list: toAdminListDetail(row, displayCurrency, aggregates.get(row.id)) },
    httpStatus: HttpStatus.OK,
  }
}

export async function listListItemsByListId(
  id: string,
  pagination: PaginationQueryParsed,
  locale: Locale,
  displayCurrency: SupportedCurrency,
): Promise<ServiceResult<PaginatedResponse<AdminListItemResponse>>> {
  const list = await findAdminListById(id)
  if (!list) return serviceError(ErrorCode.NOT_FOUND)

  const [rows, total] = await Promise.all([
    findListItemsByListIdPaged(id, pagination),
    countListItemsByListId(id),
  ])

  const averages = await buildListItemAverageMap(
    rows.map((row) => row.id),
    displayCurrency,
  )

  return {
    data: buildPaginatedResponse(
      rows.map((row) =>
        toAdminListItemResponse(row, locale, displayCurrency, averages.get(row.id) ?? null),
      ),
      pagination,
      total,
    ),
    httpStatus: HttpStatus.OK,
  }
}

export async function updateListById(
  adminId: string,
  id: string,
  input: UpdateListInput,
): Promise<ServiceResult<{ list: AdminListDetail }>> {
  if (input.coverBuffer && input.clearCoverImage)
    return serviceError(ErrorCode.IMAGE_AND_CLEAR_CONFLICT)

  const existingRow = await findAdminListByIdWithOwner(id)
  if (!existingRow) return serviceError(ErrorCode.NOT_FOUND)

  const fieldPatch: UpdateListFields = {
    ...buildListUpdatePatch(input),
    ...pickDefined({ isInspiration: input.isInspiration, language: input.language }),
  }
  const { tags } = input
  const hasCoverChange = input.coverBuffer !== null || input.clearCoverImage

  if (Object.keys(fieldPatch).length === 0 && tags === undefined && !hasCoverChange) {
    return serviceError(ErrorCode.NO_FIELDS_TO_UPDATE)
  }

  let tagSlugs: string[] | null = null
  if (tags !== undefined) {
    tagSlugs = normalizeTagSlugs(tags)
    if (tagSlugs === null) return serviceError(ErrorCode.TAG_INVALID_NAME)
  }

  const imageOutcome = await processOptionalImage(input.coverBuffer, adminId)
  if ('errorCode' in imageOutcome) return serviceError(imageOutcome.errorCode)
  const newImageId = imageOutcome.image?.id ?? null
  const patch = hasCoverChange ? { ...fieldPatch, coverImageId: newImageId } : fieldPatch

  const write: ListUpdateWrite = { existingRow, fieldPatch: patch, tagSlugs }
  const outcome = await runWrite(
    () =>
      runWithImageRollback(newImageId, ADMIN_LIST_UPDATE_CONTEXT, () =>
        db.transaction((tx) => writeListUpdate(write, tx)),
      ),
    { foreignKeyErrorCode: ErrorCode.UNPROCESSABLE_ENTITY },
  )
  if ('errorCode' in outcome) return serviceError(outcome.errorCode)
  if ('refusal' in outcome.row) {
    await rollbackImage(newImageId, ADMIN_LIST_UPDATE_CONTEXT)
    return serviceError(outcome.row.refusal)
  }
  const { coverImageId } = outcome.row.list
  await cleanupReplacedImage(existingRow.coverImageId, coverImageId, ADMIN_LIST_UPDATE_CONTEXT)

  logChanges(adminId, id, existingRow, patch)

  const aggregates = await buildAggregateMap([id], DEFAULT_DISPLAY_CURRENCY)

  if (tagSlugs === null) {
    const updatedRow = {
      ...outcome.row.list,
      listUsers: existingRow.listUsers,
      listTags: existingRow.listTags,
      coverImage: resolveCurrentImage(coverImageId, imageOutcome.image, existingRow.coverImage),
    }
    return {
      data: { list: toAdminListDetail(updatedRow, DEFAULT_DISPLAY_CURRENCY, aggregates.get(id)) },
      httpStatus: HttpStatus.OK,
    }
  }

  const refreshed = await findListWithOwner(id)
  if (!refreshed) return serviceError(ErrorCode.INTERNAL_ERROR)
  return {
    data: { list: toAdminListDetail(refreshed, DEFAULT_DISPLAY_CURRENCY, aggregates.get(id)) },
    httpStatus: HttpStatus.OK,
  }
}

export async function deleteListById(adminId: string, id: string): Promise<ServiceResult<null>> {
  const deleted = await deleteList(id)
  if (!deleted) return serviceError(ErrorCode.NOT_FOUND)

  logger.warn({ adminId, action: AdminAction.DELETE_LIST, listId: id })
  return { data: null, httpStatus: HttpStatus.NO_CONTENT }
}

async function writeListUpdate(
  write: ListUpdateWrite,
  tx: DbTransaction,
): Promise<ListUpdateWriteResult | undefined> {
  const listId = write.existingRow.id
  if (write.fieldPatch.isInspiration === true) {
    const owner = await lockListOwner(listId, tx)
    const refusal = await findInspirationRefusal(listId, owner, tx)
    if (refusal !== null) return { refusal }
    if (write.fieldPatch.language === undefined) await copyOwnerLanguage(listId, owner, tx)
  }
  const updated =
    Object.keys(write.fieldPatch).length > 0
      ? await updateList(listId, write.fieldPatch, tx)
      : write.existingRow
  if (!updated) return undefined
  if (write.tagSlugs !== null) {
    const tagIds = await upsertTagsBySlugs(write.tagSlugs, null, tx)
    await replaceListTags(listId, tagIds, tx)
  }
  return { list: updated }
}

// Read in the write transaction: an inspiration list is never reservable, so it must have no
// reservation when it is published, and only a creator's list can be published.
async function findInspirationRefusal(
  listId: string,
  owner: ListOwnerAccount | null,
  tx: DbTransaction,
): Promise<ErrorCode | null> {
  if (owner?.role !== UserRoles.CREATOR) return ErrorCode.INSPIRATION_CREATOR_ONLY
  if (await hasListReservations(listId, tx)) return ErrorCode.INSPIRATION_LIST_HAS_RESERVATIONS
  return null
}

// A copy, not a live read: the account locale is an interface preference, and changing it must not
// move the creator's published lists to other URLs. A list that already has a language keeps it.
async function copyOwnerLanguage(
  listId: string,
  owner: ListOwnerAccount | null,
  tx: DbTransaction,
): Promise<void> {
  await setListLanguageIfMissing(listId, owner?.locale ?? INSPIRATION_LIST_FALLBACK_LANGUAGE, tx)
}

async function buildAggregateMap(
  listIds: string[],
  displayCurrency: SupportedCurrency,
): Promise<Map<string, AdminListAggregate>> {
  const rows = await findListAggregatesByIds(listIds, displayCurrency)
  const map = new Map<string, AdminListAggregate>()
  for (const row of rows) {
    map.set(row.listId, { itemCount: row.itemCount, totalEstimatedPrice: row.totalEstimatedPrice })
  }
  return map
}

async function buildListItemAverageMap(
  listItemIds: string[],
  displayCurrency: SupportedCurrency,
): Promise<Map<string, string>> {
  const rows = await findListItemAverages(listItemIds, displayCurrency)
  const map = new Map<string, string>()
  for (const row of rows) {
    map.set(row.listItemId, row.averagePrice)
  }
  return map
}

function logChanges(
  adminId: string,
  listId: string,
  existingRow: List,
  fieldPatch: UpdateListFields,
): void {
  const changes = buildChanges(existingRow, fieldPatch, {
    redactFields: REDACTED_LOG_FIELDS,
    redactedValue: '<redacted>',
  })
  logger.info({ adminId, action: AdminAction.UPDATE_LIST, listId, changes })
}
