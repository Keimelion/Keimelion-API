import type { List } from '../../db/entities/lists/lists.schema.js'
import type { ListUser } from '../../db/entities/list-users/list-users.schema.js'
import type { ListTagWithTag } from '../../db/entities/list-tags/list-tags.schema.js'
import type { User } from '../../db/entities/users/users.schema.js'
import type { Image } from '../../db/entities/images/images.schema.js'
import { toOccasionTypeSummary } from './occasion-type.js'
import type { OccasionTypeRowWithTranslations } from './occasion-type.js'
import { computePriceRange } from '../utils/price-range.js'
import type { PricedSource } from '../utils/price-range.js'
import { env } from '../../config/env.js'
import { CONTRIBUTOR_ROLE_VALUES, ListUserRoles, ListVisibilities } from '@keimelion/sdk/enums'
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
  InspirationListSummaryParsed,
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

export function isInspirationList(listUsers: readonly ListMembership<unknown>[]): boolean {
  const inspirationOwnerUserId = env.INSPIRATION_OWNER_USER_ID
  if (inspirationOwnerUserId === null) return false
  return isListOwner(listUsers, inspirationOwnerUserId)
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
  occasionType: OccasionTypeRowWithTranslations | null
  listItems: PublicListItemRow[]
}

interface InspirationListItemRow {
  id: string
  updatedAt: Date
  item: { id: string; image: Image | null; sources: PricedSource[] }
}

export interface InspirationListRow extends List {
  occasionType: OccasionTypeRowWithTranslations | null
  listTags: ListTagWithTag[]
  listItems: InspirationListItemRow[]
}

type ListOverviewRow = Pick<InspirationListRow, 'updatedAt' | 'occasionType' | 'listItems'>

export type ListOverview = Pick<
  InspirationListSummaryParsed,
  'occasionType' | 'itemCount' | 'cover' | 'priceRange' | 'updatedAt'
>

export function toListOverview(row: ListOverviewRow, locale: Locale): ListOverview {
  const cover = row.listItems.find((listItem) => listItem.item.image !== null)?.item.image ?? null
  return {
    occasionType: row.occasionType ? toOccasionTypeSummary(row.occasionType, locale) : null,
    itemCount: row.listItems.length,
    cover: cover ? toImageDetail(cover) : null,
    priceRange: computePriceRange(row.listItems.map((listItem) => listItem.item.sources)),
    updatedAt: findLastChange(row),
  }
}

function findLastChange(row: ListOverviewRow): Date {
  return row.listItems.reduce(
    (latest, { updatedAt }) => (updatedAt > latest ? updatedAt : latest),
    row.updatedAt,
  )
}

export function toPublicListDetail(row: PublicListRow, locale: Locale): PublicListDetail {
  const ownerUser = findOwnerUser(row.listUsers)
  return {
    id: row.id,
    title: row.title,
    slug: row.slug,
    description: row.description ?? null,
    occasionTypeId: row.occasionTypeId ?? null,
    eventDate: row.eventDate,
    isInspiration: isInspirationList(row.listUsers),
    owner: ownerUser ? toPublicUserDetail(ownerUser) : null,
    tags: row.listTags.map((link) => toTagPublic(link.tag)),
    items: row.listItems.map((listItem) => toPublicListItem(listItem, locale)),
    createdAt: row.createdAt,
    ...toListOverview(row, locale),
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
