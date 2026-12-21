import type { List } from '../../db/entities/lists/lists.schema.js'
import type { ListUser } from '../../db/entities/list-users/list-users.schema.js'
import type { ListTagWithTag } from '../../db/entities/list-tags/list-tags.schema.js'
import type { User } from '../../db/entities/users/users.schema.js'
import type { Image } from '../../db/entities/images/images.schema.js'
import type { OccasionTypeRowWithTranslations } from './occasion-type.js'
import { env } from '../../config/env.js'
import {
  CONTRIBUTOR_ROLE_VALUES,
  ListUserRoles,
  ListVisibilities,
  UserRoles,
} from '@keimelion/sdk/enums'
import type { ListUserRole, Locale } from '@keimelion/sdk/enums'
import { isActiveAccount, toUserDetail } from './user.js'
import { toTagPublic } from './tag.js'
import {
  resolveItemStatus,
  resolveListItemName,
  toItemCategoriesPublic,
  toItemSourceDetail,
} from './item.js'
import type { ItemRowWithSources, ListItemRowWithReservedTotal } from './item.js'
import { toImageDetail } from '../../features/uploads/images.mapper.js'
import type { AccountState, UserDetail, UserRowWithAvatar } from './user.js'
import { toListMemberUser } from './collaborator.js'
import type { CollaboratorSummary } from './collaborator.js'
import type {
  ContributorListItemDetailParsed,
  ListDetailParsed,
  PublicItemDetailParsed,
  PublicListDetailParsed,
  PublicListItemDetailParsed,
  PublicUserSummaryParsed,
} from '@keimelion/sdk/schemas'

export type ListDetail = ListDetailParsed

export interface ListUserWithUser extends ListUser {
  user: UserRowWithAvatar | null
}

export interface ListRowWithOwner extends List {
  listUsers: ListUserWithUser[]
  listTags: ListTagWithTag[]
}

interface ListMembership<TUser> {
  userId: string
  role: ListUserRole
  user: TUser
}

export function findOwnerUser<TUser>(
  listUsers: readonly ListMembership<TUser | null>[],
): TUser | null {
  return listUsers.find((member) => member.role === ListUserRoles.OWNER)?.user ?? null
}

export function isListOwner(
  listUsers: readonly ListMembership<unknown>[],
  userId: string,
): boolean {
  return listUsers.some((member) => member.userId === userId && member.role === ListUserRoles.OWNER)
}

export type InspirationOwner = AccountState & Pick<User, 'role'>

interface InspirationCandidate<TUser extends InspirationOwner> {
  isInspiration: boolean
  listUsers: readonly ListMembership<TUser | null>[]
}

// Mirrors the SQL of findInspirationLists: every list of the official account
// (INSPIRATION_OWNER_USER_ID), and the lists an admin published for an active creator.
export function isInspirationList(list: InspirationCandidate<InspirationOwner>): boolean {
  return isOfficialInspirationList(list.listUsers) || findInspirationCreator(list) !== null
}

export function findInspirationCreator<TUser extends InspirationOwner>(
  list: InspirationCandidate<TUser>,
): TUser | null {
  if (!list.isInspiration || isOfficialInspirationList(list.listUsers)) return null
  const owner = findOwnerUser(list.listUsers)
  if (owner?.role !== UserRoles.CREATOR || !isActiveAccount(owner)) return null
  return owner
}

function isOfficialInspirationList(listUsers: readonly ListMembership<unknown>[]): boolean {
  const officialOwnerUserId = env.INSPIRATION_OWNER_USER_ID
  if (officialOwnerUserId === null) return false
  return isListOwner(listUsers, officialOwnerUserId)
}

// The owner and the editors always see their list. Anyone else, viewers included, sees it only while it is public and its owner's
// account is active (shadow ban); otherwise they get the same 404 as an unknown list.
export function isListVisibleTo(
  list: Pick<List, 'visibility'> & { listUsers: readonly ListMembership<AccountState | null>[] },
  userId: string | null,
): boolean {
  if (userId !== null && isListContributor(list.listUsers, userId)) return true
  return list.visibility === ListVisibilities.PUBLIC && hasActiveOwner(list.listUsers)
}

export function hasActiveOwner(listUsers: readonly ListMembership<AccountState | null>[]): boolean {
  return isActiveAccount(findOwnerUser(listUsers))
}

export function isListContributor(
  listUsers: readonly ListMembership<unknown>[],
  userId: string,
): boolean {
  const contributorRoles: readonly ListUserRole[] = CONTRIBUTOR_ROLE_VALUES
  return listUsers.some(
    (member) => member.userId === userId && contributorRoles.includes(member.role),
  )
}

export function extractOwnerDetail(row: ListRowWithOwner): UserDetail | null {
  const ownerUser = findOwnerUser(row.listUsers)
  return ownerUser ? toUserDetail(ownerUser) : null
}

export type ListDetailWithoutCollaborators = Omit<ListDetail, 'collaborators'>

export function toListDetail(
  row: ListRowWithOwner,
  collaborators: CollaboratorSummary[],
): ListDetail {
  return { ...toListDetailWithoutCollaborators(row), collaborators }
}

export function toListDetailWithoutCollaborators(
  row: ListRowWithOwner,
): ListDetailWithoutCollaborators {
  const ownerUser = findOwnerUser(row.listUsers)
  return {
    id: row.id,
    title: row.title,
    slug: row.slug,
    description: row.description ?? null,
    visibility: row.visibility,
    occasionTypeId: row.occasionTypeId ?? null,
    eventDate: row.eventDate,
    personalNote: row.personalNote ?? null,
    isInspiration: row.isInspiration,
    owner: ownerUser ? toListMemberUser(ownerUser) : null,
    tags: row.listTags.map((link) => toTagPublic(link.tag)),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  }
}

export type PublicUserDetail = PublicUserSummaryParsed

export type PublicListItemDetail = PublicListItemDetailParsed

export type PublicItemDetail = PublicItemDetailParsed

export type PublicListDetail = PublicListDetailParsed

export interface PublicListUserRow extends ListUser {
  user: (User & { avatarImage: Image | null }) | null
}

export interface PublicListItemRow extends ListItemRowWithReservedTotal {
  item: ItemRowWithSources
}

export type ContributorListItemDetail = ContributorListItemDetailParsed

export interface PublicUserRow extends Pick<User, 'id' | 'username'> {
  avatarImage: Image | null
}

export interface ContributorListItemRow extends PublicListItemRow {
  addedByUser: PublicUserRow | null
}

export interface PublicListRow extends List {
  listUsers: PublicListUserRow[]
  listTags: ListTagWithTag[]
  listItems: PublicListItemRow[]
}

interface InspirationListItemRow {
  id: string
  item: { id: string; image: Image | null }
}

export interface InspirationOwnerRow extends PublicUserRow, InspirationOwner {}

interface InspirationListUserRow {
  userId: string
  role: ListUserRole
  user: InspirationOwnerRow | null
}

export interface InspirationListRow extends List {
  occasionType: OccasionTypeRowWithTranslations | null
  listItems: InspirationListItemRow[]
  listUsers: InspirationListUserRow[]
}

export function toPublicListDetail(row: PublicListRow, locale: Locale): PublicListDetail {
  const ownerUser = findOwnerUser(row.listUsers)
  const creator = findInspirationCreator(row)
  return {
    id: row.id,
    title: row.title,
    slug: row.slug,
    description: row.description ?? null,
    occasionTypeId: row.occasionTypeId ?? null,
    eventDate: row.eventDate,
    personalNote: row.personalNote ?? null,
    isInspiration: isInspirationList(row),
    owner: ownerUser ? toPublicUserDetail(ownerUser) : null,
    creator: creator ? toPublicUserDetail(creator) : null,
    tags: row.listTags.map((link) => toTagPublic(link.tag)),
    items: row.listItems.map((listItem) => toPublicListItem(listItem, locale)),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  }
}

export function toPublicUserDetail(user: PublicUserRow): PublicUserDetail {
  return {
    id: user.id,
    username: user.username ?? null,
    avatar: user.avatarImage ? toImageDetail(user.avatarImage) : null,
  }
}

export function toContributorListItemDetail(
  row: ContributorListItemRow,
  locale: Locale,
): ContributorListItemDetail {
  return {
    ...toPublicListItem(row, locale),
    addedBy: row.addedByUser ? toPublicUserDetail(row.addedByUser) : null,
  }
}

function toPublicListItem(row: PublicListItemRow, locale: Locale): PublicListItemDetail {
  return {
    id: row.id,
    listId: row.listId,
    itemId: row.itemId,
    quantityDesired: row.quantityDesired,
    quantityReservedTotal: row.quantityReservedTotal,
    itemStatus: resolveItemStatus(row.quantityReservedTotal, row.quantityDesired),
    sortOrder: row.sortOrder ?? null,
    creatorNote: row.creatorNote ?? null,
    customName: row.customName ?? null,
    customUrl: row.customUrl ?? null,
    name: resolveListItemName(row),
    item: toPublicItemDetail(row.item, locale),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  }
}

export function toPublicItemDetail(item: ItemRowWithSources, locale: Locale): PublicItemDetail {
  return {
    id: item.id,
    name: item.name,
    description: item.description ?? null,
    imageId: item.imageId ?? null,
    image: item.image ? toImageDetail(item.image) : null,
    sources: item.sources.map((source) => toItemSourceDetail(source)),
    categories: toItemCategoriesPublic(item.itemCategories, locale),
    tags: item.itemTags.map((link) => toTagPublic(link.tag)),
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
  }
}
