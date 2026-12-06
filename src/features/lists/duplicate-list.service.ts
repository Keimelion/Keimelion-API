import { ErrorCode, HttpStatus, ListStatuses, ListVisibilities } from '@keimelion/sdk/enums'
import type { Locale } from '@keimelion/sdk/enums'
import { MAX_LIST_TITLE_LENGTH } from '@keimelion/sdk/schemas'
import type { ListsDuplicateRequestParsed } from '@keimelion/sdk/schemas'
import { findListWithOwner } from '../../db/entities/lists/lists.repository.js'
import { replaceListTags } from '../../db/entities/list-tags/list-tags.repository.js'
import { serviceError } from '../../shared/utils/response.js'
import {
  findOwnerUser,
  isInspirationList,
  isListContributor,
  toListDetail,
} from '../../shared/types/list.js'
import { buildCollaboratorsForList } from './collaborators.mapper.js'
import { insertOwnedList } from './lists.service.js'
import { findListItemsToDuplicate, insertListItems } from './lists.repository.js'
import type { User } from '../../db/entities/users/users.schema.js'
import type { ListDetail, ListRowWithOwner } from '../../shared/types/list.js'
import type { ServiceResult } from '../../shared/types/service.js'
import type { DuplicableListItem, InsertListItem } from './lists.repository.js'

const COPY_TITLE_SUFFIXES: Record<Locale, string> = {
  en: ' (copy)',
  fr: ' (copie)',
}

export async function duplicateUserList(
  user: User,
  sourceListId: string,
  input: ListsDuplicateRequestParsed,
  locale: Locale,
): Promise<ServiceResult<{ list: ListDetail }>> {
  const source = await findListWithOwner(sourceListId, { excludeDeleted: true })
  if (!source) return serviceError(ErrorCode.NOT_FOUND)

  const isCallerList = isListContributor(source.listUsers, user.id)
  if (!isCallerList && !isDuplicableInspirationList(source))
    return serviceError(ErrorCode.NOT_FOUND)

  const sourceItems = await findListItemsToDuplicate(source.id)
  const tagIds = source.listTags.map((link) => link.tagId)
  const outcome = await insertOwnedList(
    user,
    {
      title: input.title ?? buildDefaultTitle(source.title, isCallerList, locale),
      description: source.description,
      occasionTypeId: source.occasionTypeId,
      eventDate: null,
    },
    async (listId, tx) => {
      await insertListItems(buildCopiedItems(sourceItems, listId, user.id, isCallerList), tx)
      if (tagIds.length > 0) await replaceListTags(listId, tagIds, tx)
    },
  )
  if ('errorCode' in outcome) return serviceError(outcome.errorCode)

  const created =
    tagIds.length > 0 ? ((await findListWithOwner(outcome.row.id)) ?? outcome.row) : outcome.row
  return {
    data: { list: toListDetail(created, await buildCollaboratorsForList(created)) },
    httpStatus: HttpStatus.CREATED,
  }
}

function isDuplicableInspirationList(list: ListRowWithOwner): boolean {
  if (list.visibility !== ListVisibilities.PUBLIC || list.listStatus !== ListStatuses.ACTIVE)
    return false
  if (!isInspirationList(list.listUsers)) return false
  const owner = findOwnerUser(list.listUsers)
  return owner !== null && owner.deletedAt === null && owner.bannedAt === null
}

// A copy of the caller's own list gets a "(copy)" suffix; an inspiration list becomes theirs under its own title.
function buildDefaultTitle(sourceTitle: string, isCallerList: boolean, locale: Locale): string {
  if (!isCallerList) return sourceTitle
  const suffix = COPY_TITLE_SUFFIXES[locale]
  return `${sourceTitle.slice(0, MAX_LIST_TITLE_LENGTH - suffix.length).trimEnd()}${suffix}`
}

// The owner's notes travel only with the caller's own lists, never out of an inspiration list.
function buildCopiedItems(
  sourceItems: DuplicableListItem[],
  listId: string,
  userId: string,
  keepCreatorNotes: boolean,
): InsertListItem[] {
  return sourceItems.map((sourceItem, position) => ({
    listId,
    itemId: sourceItem.itemId,
    quantityDesired: sourceItem.quantityDesired,
    sortOrder: position,
    creatorNote: keepCreatorNotes ? sourceItem.creatorNote : null,
    customName: sourceItem.customName,
    customUrl: sourceItem.customUrl,
    addedByUserId: userId,
  }))
}
