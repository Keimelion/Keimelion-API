import { db } from '../../db/client.js'
import type { DbTransaction } from '../../db/client.js'
import { buildPaginatedResponse } from '../../shared/utils/pagination.js'
import { ErrorCode, HttpStatus, ListUserRoles } from '@keimelion/sdk/enums'
import type {
  ListsCreateRequestParsed,
  ListsListEntryParsed,
  ListsListQueryParsed,
  ListsSetVisibilityRequestParsed,
  ListsUpdateRequestParsed,
  PaginatedResponse,
} from '@keimelion/sdk/schemas'
import { serviceError } from '../../shared/utils/response.js'
import { runWrite } from '../../shared/utils/admin-write.js'
import { buildListShareCode, normalizeTagSlugs } from '../../shared/utils/slug.js'
import { isPgForeignKeyViolation, isPgUniqueViolation } from '../../shared/db/pg-errors.js'
import { logger } from '../../shared/utils/logger.js'
import {
  buildListUpdatePatch,
  findListWithOwner,
  insertList,
  updateList,
  deleteList,
} from '../../db/entities/lists/lists.repository.js'
import { insertListUser } from '../../db/entities/list-users/list-users.repository.js'
import { findUserByIdWithAvatar } from '../../db/entities/users/users.repository.js'
import { upsertTagsBySlugs } from '../../db/entities/tags/tags.repository.js'
import { replaceListTags } from '../../db/entities/list-tags/list-tags.repository.js'
import { isListOwner, toListDetail } from '../../shared/types/list.js'
import { findListsAccessibleBy, countListsAccessibleBy } from './lists.repository.js'
import { buildCollaboratorsByListId, buildCollaboratorsForList } from './collaborators.mapper.js'
import type { User } from '../../db/entities/users/users.schema.js'
import type { InsertList } from '../../db/entities/lists/lists.repository.js'
import type { ListDetail, ListRowWithOwner } from '../../shared/types/list.js'
import {
  cleanupReplacedImage,
  processOptionalImage,
  resolveCurrentImage,
  runWithImageRollback,
} from '../uploads/images.service.js'
import type { ServiceResult } from '../../shared/types/service.js'

const MAX_SLUG_RETRIES = 3
const LIST_UPDATE_CONTEXT = 'list.update'

export async function createUserList(
  user: User,
  input: ListsCreateRequestParsed,
): Promise<ServiceResult<{ list: ListDetail }>> {
  const tagSlugs = input.tags === undefined ? [] : normalizeTagSlugs(input.tags)
  if (tagSlugs === null) return serviceError(ErrorCode.TAG_INVALID_NAME)

  const fillTags: FillNewList | null =
    tagSlugs.length > 0
      ? async (listId, tx) => {
          const tagIds = await upsertTagsBySlugs(tagSlugs, user.id, tx)
          await replaceListTags(listId, tagIds, tx)
        }
      : null
  const outcome = await insertOwnedList(user, buildCreateFields(input), fillTags)
  if ('errorCode' in outcome) return serviceError(outcome.errorCode)

  const sourceRow =
    tagSlugs.length > 0 ? ((await findListWithOwner(outcome.row.id)) ?? outcome.row) : outcome.row
  return {
    data: { list: toListDetail(sourceRow, await buildCollaboratorsForList(sourceRow)) },
    httpStatus: HttpStatus.CREATED,
  }
}

export async function listUserLists(
  userId: string,
  input: ListsListQueryParsed,
): Promise<ServiceResult<PaginatedResponse<ListsListEntryParsed>>> {
  const [rows, total] = await Promise.all([
    findListsAccessibleBy(userId, input, input.sort),
    countListsAccessibleBy(userId),
  ])

  const collaboratorsByListId = await buildCollaboratorsByListId(rows)
  const items = rows.map((row) => ({
    ...toListDetail(row, collaboratorsByListId.get(row.id) ?? []),
    itemCount: row.itemCount,
  }))
  return {
    data: buildPaginatedResponse(items, input, total),
    httpStatus: HttpStatus.OK,
  }
}

export async function getUserListById(
  list: ListRowWithOwner,
): Promise<ServiceResult<{ list: ListDetail }>> {
  return {
    data: { list: toListDetail(list, await buildCollaboratorsForList(list)) },
    httpStatus: HttpStatus.OK,
  }
}

export interface UpdateUserListInput extends Omit<ListsUpdateRequestParsed, 'clearCoverImage'> {
  coverBuffer: Buffer | null
  clearCoverImage: boolean
}

export async function updateUserList(
  existing: ListRowWithOwner,
  userId: string,
  input: UpdateUserListInput,
): Promise<ServiceResult<{ list: ListDetail }>> {
  const hasCoverChange = input.coverBuffer !== null || input.clearCoverImage
  const hasOwnerOnlyChange = input.personalNote !== undefined || hasCoverChange
  if (hasOwnerOnlyChange && !isListOwner(existing.listUsers, userId))
    return serviceError(ErrorCode.FORBIDDEN)
  if (input.coverBuffer && input.clearCoverImage)
    return serviceError(ErrorCode.IMAGE_AND_CLEAR_CONFLICT)

  const fieldPatch = buildListUpdatePatch(input)
  const { tags } = input
  if (Object.keys(fieldPatch).length === 0 && tags === undefined && !hasCoverChange) {
    return serviceError(ErrorCode.NO_FIELDS_TO_UPDATE)
  }

  let tagSlugs: string[] | null = null
  if (tags !== undefined) {
    tagSlugs = normalizeTagSlugs(tags)
    if (tagSlugs === null) return serviceError(ErrorCode.TAG_INVALID_NAME)
  }

  const imageOutcome = await processOptionalImage(input.coverBuffer, userId)
  if ('errorCode' in imageOutcome) return serviceError(imageOutcome.errorCode)
  const newImageId = imageOutcome.image?.id ?? null
  const patch = hasCoverChange ? { ...fieldPatch, coverImageId: newImageId } : fieldPatch

  const writeOutcome = await runWrite(
    () =>
      runWithImageRollback(newImageId, LIST_UPDATE_CONTEXT, () =>
        db.transaction(async (tx) => {
          const updated =
            Object.keys(patch).length > 0 ? await updateList(existing.id, patch, tx) : existing
          if (tagSlugs !== null) {
            const tagIds = await upsertTagsBySlugs(tagSlugs, userId, tx)
            await replaceListTags(existing.id, tagIds, tx)
          }
          return updated
        }),
      ),
    { foreignKeyErrorCode: ErrorCode.UNPROCESSABLE_ENTITY },
  )
  if ('errorCode' in writeOutcome) return serviceError(writeOutcome.errorCode)
  const { coverImageId } = writeOutcome.row
  await cleanupReplacedImage(existing.coverImageId, coverImageId, LIST_UPDATE_CONTEXT)

  if (tagSlugs === null) {
    const refreshed: ListRowWithOwner = {
      ...writeOutcome.row,
      listUsers: existing.listUsers,
      listTags: existing.listTags,
      coverImage: resolveCurrentImage(coverImageId, imageOutcome.image, existing.coverImage),
    }
    return {
      data: { list: toListDetail(refreshed, await buildCollaboratorsForList(refreshed)) },
      httpStatus: HttpStatus.OK,
    }
  }

  const refreshed = await findListWithOwner(existing.id)
  if (!refreshed) return serviceError(ErrorCode.NOT_FOUND)
  return {
    data: { list: toListDetail(refreshed, await buildCollaboratorsForList(refreshed)) },
    httpStatus: HttpStatus.OK,
  }
}

export async function setUserListVisibility(
  existing: ListRowWithOwner,
  input: ListsSetVisibilityRequestParsed,
): Promise<ServiceResult<{ list: ListDetail }>> {
  if (existing.visibility === input.visibility) return getUserListById(existing)

  const updated = await updateList(existing.id, { visibility: input.visibility })
  if (!updated) return serviceError(ErrorCode.NOT_FOUND)
  return getUserListById({ ...existing, ...updated })
}

export async function deleteUserList(id: string): Promise<ServiceResult<null>> {
  await deleteList(id)
  return { data: null, httpStatus: HttpStatus.NO_CONTENT }
}

export interface NewListFields {
  title: string
  description: string | null
  occasionTypeId: string | null
  eventDate: string | null
}

export type FillNewList = (listId: string, tx: DbTransaction) => Promise<void>

// Inserts a list owned by the user under a short share code, retrying on a collision; fillList runs in the same transaction.
export async function insertOwnedList(
  user: User,
  fields: NewListFields,
  fillList: FillNewList | null,
): Promise<{ row: ListRowWithOwner } | { errorCode: ErrorCode }> {
  for (let attempt = 0; attempt < MAX_SLUG_RETRIES; attempt += 1) {
    const slug = buildListShareCode()
    const outcome = await tryInsertList(user, { ...fields, slug }, fillList)
    if ('row' in outcome) return outcome
    if (outcome.retriable) continue
    return { errorCode: outcome.errorCode }
  }
  return { errorCode: ErrorCode.SLUG_GENERATION_EXHAUSTED }
}

interface InsertAttemptFailure {
  errorCode: ErrorCode
  retriable: boolean
}

async function tryInsertList(
  user: User,
  payload: InsertList,
  fillList: FillNewList | null,
): Promise<{ row: ListRowWithOwner } | InsertAttemptFailure> {
  try {
    const created = await db.transaction(async (tx) => {
      const inserted = await insertList(payload, tx)
      if (!inserted) throw new Error('List insert returned no row')
      const ownerMembership = await insertListUser(inserted.id, user.id, ListUserRoles.OWNER, tx)
      if (!ownerMembership) throw new Error('Owner list_users insert returned no row')
      if (fillList !== null) await fillList(inserted.id, tx)
      return { list: inserted, ownerMembership }
    })
    const owner = (await findUserByIdWithAvatar(user.id)) ?? null
    const row: ListRowWithOwner = {
      ...created.list,
      listUsers: [{ ...created.ownerMembership, user: owner }],
      listTags: [],
      coverImage: null,
    }
    return { row }
  } catch (error) {
    if (isPgUniqueViolation(error)) return { errorCode: ErrorCode.CONFLICT, retriable: true }
    if (isPgForeignKeyViolation(error))
      return { errorCode: ErrorCode.UNPROCESSABLE_ENTITY, retriable: false }
    logger.error({ error }, 'List creation failed')
    return { errorCode: ErrorCode.INTERNAL_ERROR, retriable: false }
  }
}

function buildCreateFields(input: ListsCreateRequestParsed): NewListFields {
  return {
    title: input.title,
    description: input.description ?? null,
    occasionTypeId: input.occasionTypeId ?? null,
    eventDate: input.eventDate ?? null,
  }
}
