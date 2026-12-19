import { ErrorCode, HttpStatus } from '@keimelion/sdk/enums'
import type { Locale } from '@keimelion/sdk/enums'
import type { PaginatedResponse, UsersListViewedListsQueryParsed } from '@keimelion/sdk/schemas'
import {
  deleteListViewer,
  upsertListViewer,
} from '../../../db/entities/list-users/list-users.repository.js'
import { findListWithOwnerBySlug } from '../../../db/entities/lists/lists.repository.js'
import { isPgForeignKeyViolation } from '../../../shared/db/pg-errors.js'
import {
  isInspirationList,
  isListContributor,
  isListVisibleTo,
  toPublicListDetail,
} from '../../../shared/types/list.js'
import type { PublicListDetail } from '../../../shared/types/list.js'
import type { ServiceResult } from '../../../shared/types/service.js'
import { buildPaginatedResponse } from '../../../shared/utils/pagination.js'
import { serviceError } from '../../../shared/utils/response.js'
import { countViewedLists, findViewedLists } from './viewed-lists.repository.js'

export async function listViewedLists(
  userId: string,
  input: UsersListViewedListsQueryParsed,
  locale: Locale,
): Promise<ServiceResult<PaginatedResponse<PublicListDetail>>> {
  const [rows, total] = await Promise.all([
    findViewedLists(userId, input),
    countViewedLists(userId),
  ])
  return {
    data: buildPaginatedResponse(
      rows.map(({ list }) => toPublicListDetail(list, locale)),
      input,
      total,
    ),
    httpStatus: HttpStatus.OK,
  }
}

// Idempotent. Nothing is recorded for the owner, the editors or an inspiration list.
export async function recordViewedList(userId: string, slug: string): Promise<ServiceResult<null>> {
  const list = await findListWithOwnerBySlug(slug)
  if (!list || !isListVisibleTo(list, userId)) return serviceError(ErrorCode.NOT_FOUND)
  if (isListContributor(list.listUsers, userId) || isInspirationList(list.listUsers)) {
    return { data: null, httpStatus: HttpStatus.NO_CONTENT }
  }

  try {
    await upsertListViewer(list.id, userId)
  } catch (error) {
    // The list was deleted since it was read.
    if (isPgForeignKeyViolation(error)) return serviceError(ErrorCode.NOT_FOUND)
    throw error
  }
  return { data: null, httpStatus: HttpStatus.NO_CONTENT }
}

// Always 204: whether the list exists or is still public is not revealed.
export async function removeViewedList(userId: string, slug: string): Promise<ServiceResult<null>> {
  await deleteListViewer(slug, userId)
  return { data: null, httpStatus: HttpStatus.NO_CONTENT }
}
