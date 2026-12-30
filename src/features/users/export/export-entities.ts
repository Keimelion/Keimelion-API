import { findUserByIdWithAvatar } from '../../../db/entities/users/users.repository.js'
import {
  findFeedbackByUser,
  findImagesByUploaderForExport,
  findItemContributionsByUser,
  findItemsByCreator,
  findItemSourcesByCreator,
  findListInvitesForExport,
  findListItemsForExport,
  findListsOwnedByForExport,
  findListTagsForOwner,
  findListUsersForExport,
  findReportsByUser,
  findReservationDigestsForExport,
  findExternalAccountsForExport,
  findReservationsForExport,
  findTagsCreatedByUser,
} from './rgpd-export.repository.js'
import type {
  ItemContributionExportSourceRow,
  ReportExportSourceRow,
} from './rgpd-export.repository.js'
import { toUserDetail } from '../../../shared/types/user.js'
import { toFeedbackDetail } from '../../../shared/types/feedback.js'
import {
  toItemDetail,
  toItemSourceDetailWithoutShop,
  toListItemDetail,
} from '../../../shared/types/item.js'
import { toListDetailWithoutCollaborators } from '../../../shared/types/list.js'
import { resolveInviteStatus } from '../../../shared/types/collaborator.js'
import { toTagDetail } from '../../../shared/types/tag.js'
import { toImageDetail } from '../../uploads/images.mapper.js'
import type { List } from '../../../db/entities/lists/lists.schema.js'
import type { ListInvite } from '../../../db/entities/list-invites/list-invites.schema.js'
import type { ListUser } from '../../../db/entities/list-users/list-users.schema.js'
import type { ListTag } from '../../../db/entities/list-tags/list-tags.schema.js'
import type { ReservationDigest } from '../../../db/entities/reservation-digests/reservation-digests.schema.js'
import type { ListDetailWithoutCollaborators } from '../../../shared/types/list.js'
import type { ItemSource } from '../../../db/entities/item-sources/item-sources.schema.js'
import type {
  ItemSourceDetail,
  ListItemDetail,
  ListItemRowWithReservedTotal,
} from '../../../shared/types/item.js'
import type { ItemContributionChangesParsed } from '@keimelion/sdk/schemas'
import type {
  InviteStatus,
  ItemContributionAction,
  ListUserRole,
  ReportReason,
  ReportStatus,
  ReportTargetType,
} from '@keimelion/sdk/enums'

export interface ExportListTagRow {
  listId: string
  tagId: string
  createdAt: Date
  updatedAt: Date
}

export function toExportListTagRow(row: ListTag): ExportListTagRow {
  return {
    listId: row.listId,
    tagId: row.tagId,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  }
}

export interface ExportListUserRow {
  listId: string
  role: ListUserRole
  createdAt: Date
  updatedAt: Date
}

export function toExportListUserRow(row: ListUser): ExportListUserRow {
  return {
    listId: row.listId,
    role: row.role,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  }
}

export interface ExportListInviteRow {
  listId: string
  invitedEmail: string
  role: ListUserRole
  inviteStatus: InviteStatus
  acceptedAt: Date | null
  createdAt: Date
}

export function toExportListInviteRow(row: ListInvite, now: Date): ExportListInviteRow {
  return {
    listId: row.listId,
    invitedEmail: row.invitedEmail,
    role: row.role,
    inviteStatus: resolveInviteStatus(row, now),
    acceptedAt: row.acceptedAt ?? null,
    createdAt: row.createdAt,
  }
}

export interface ExportReportRow {
  id: string
  targetType: ReportTargetType
  targetId: string
  reason: ReportReason
  description: string | null
  status: ReportStatus
  createdAt: Date
}

export function toExportReportRow(row: ReportExportSourceRow): ExportReportRow {
  return {
    id: row.id,
    targetType: row.targetType,
    targetId: row.targetId,
    reason: row.reason,
    description: row.description,
    status: row.reportStatus,
    createdAt: row.createdAt,
  }
}

export interface ExportReservationDigestRow {
  listId: string
  lastSentAt: Date
  createdAt: Date
}

export function toExportReservationDigestRow(row: ReservationDigest): ExportReservationDigestRow {
  return { listId: row.listId, lastSentAt: row.lastSentAt, createdAt: row.createdAt }
}

export interface ExportItemContributionRow {
  id: string
  itemId: string
  action: ItemContributionAction
  changes: ItemContributionChangesParsed
  createdAt: Date
}

export function toExportItemContributionRow(
  row: ItemContributionExportSourceRow,
): ExportItemContributionRow {
  return {
    id: row.id,
    itemId: row.itemId,
    action: row.action,
    changes: row.changes,
    createdAt: row.createdAt,
  }
}

// affiliate_url is an internal monetisation field, not data provided by the user: it is not exported.
export interface ExportItemSourceRow extends ItemSourceDetail {
  originalUrl: string | null
}

export function toExportItemSourceRow(row: ItemSource): ExportItemSourceRow {
  return { ...toItemSourceDetailWithoutShop(row), originalUrl: row.originalUrl }
}

// RGPD: exports whether the requester added the item, never the id of another member who did
// (another member's identifier is not the requester's data, same rule as list-users.csv).
export interface ExportListItemRow extends ListItemDetail {
  isAddedByMe: boolean
}

export function toExportListItemRow(
  listItem: ListItemRowWithReservedTotal,
  userId: string,
): ExportListItemRow {
  return { ...toListItemDetail(listItem), isAddedByMe: listItem.addedByUserId === userId }
}

export interface ExportListRow extends ListDetailWithoutCollaborators {
  coverImageId: string | null
}

export function toExportListRow(list: List): ExportListRow {
  const row = { ...list, listUsers: [], listTags: [], coverImage: null }
  return { ...toListDetailWithoutCollaborators(row), coverImageId: list.coverImageId }
}

/**
 * Descriptor for a single entity exported in the RGPD CSV archive.
 *
 * Extensibility contract (RGPD art. 20 — right to portability):
 * Adding a new user-linked table (direct FK `user_id` OR transitive, e.g.
 * `list_items` → `lists` → `users`) to the export requires exactly:
 *   1. Define a new `ExportEntityDescriptor` with:
 *      - `filename`: unique CSV filename inside the ZIP (e.g. `lists.csv`)
 *      - `columns`: explicit allow-list of column headers (NEVER spread a DB
 *        row — this guarantees no sensitive column leaks by accident)
 *      - `fetchRows`: async function that resolves to plain rows scoped to
 *        the given `userId`
 *   2. Append the descriptor to `EXPORT_ENTITY_REGISTRY` below
 *
 * Security invariants (do NOT relax):
 *   - Row mappers MUST filter sensitive fields (passwordHash, verify/reset
 *     tokens, refresh secrets, banReason, deletion audit internals…). Prefer
 *     going through a `toBaseX` mapper that already strips them.
 *   - `columns` is an allow-list — any key present in a row but absent from
 *     `columns` is silently dropped by csv-stringify.
 *   - Anti-formula-injection is enforced globally by `escape_formulas: true`
 *     in `csv-archive-writer.ts` — do NOT disable it per entity.
 */
export interface ExportEntityDescriptor {
  filename: string
  columns: string[]
  fetchRows: (userId: string) => Promise<object[]>
}

const profileEntityDescriptor: ExportEntityDescriptor = {
  filename: 'profile.csv',
  columns: [
    'id',
    'email',
    'username',
    'authProvider',
    'role',
    'isCgvAccepted',
    'cgvAcceptedAt',
    'isMarketingOptedIn',
    'emailPreferences.news',
    'emailPreferences.giftReserved',
    'locale',
    'defaultCurrency',
    'emailVerifiedAt',
    'emailVerificationDeadlineAt',
    'lastActiveAt',
    'createdAt',
    'updatedAt',
  ],
  fetchRows: async (userId: string) => {
    const user = await findUserByIdWithAvatar(userId)
    if (!user) return []
    return [toUserDetail(user)]
  },
}

const itemsEntityDescriptor: ExportEntityDescriptor = {
  filename: 'items.csv',
  columns: ['id', 'name', 'description', 'gtin', 'imageId', 'createdAt', 'updatedAt'],
  fetchRows: async (userId: string) => {
    const userItems = await findItemsByCreator(userId)
    return userItems.map((item) => toItemDetail(item))
  },
}

const itemSourcesEntityDescriptor: ExportEntityDescriptor = {
  filename: 'item-sources.csv',
  columns: [
    'id',
    'itemId',
    'shopId',
    'sourceUrl',
    'originalUrl',
    'price',
    'currency',
    'createdAt',
    'updatedAt',
  ],
  fetchRows: async (userId: string) => {
    const sources = await findItemSourcesByCreator(userId)
    return sources.map(toExportItemSourceRow)
  },
}

const itemContributionsEntityDescriptor: ExportEntityDescriptor = {
  filename: 'item-contributions.csv',
  columns: ['id', 'itemId', 'action', 'changes', 'createdAt'],
  fetchRows: async (userId: string) => {
    const rows = await findItemContributionsByUser(userId)
    return rows.map(toExportItemContributionRow)
  },
}

const listItemsEntityDescriptor: ExportEntityDescriptor = {
  filename: 'list-items.csv',
  columns: [
    'id',
    'listId',
    'itemId',
    'quantityDesired',
    'quantityReservedTotal',
    'itemStatus',
    'sortOrder',
    'creatorNote',
    'customName',
    'customUrl',
    'isAddedByMe',
    'createdAt',
    'updatedAt',
  ],
  fetchRows: async (userId: string) => {
    const userListItems = await findListItemsForExport(userId)
    return userListItems.map((listItem) => toExportListItemRow(listItem, userId))
  },
}

const listsEntityDescriptor: ExportEntityDescriptor = {
  filename: 'lists.csv',
  columns: [
    'id',
    'title',
    'slug',
    'description',
    'visibility',
    'occasionTypeId',
    'eventDate',
    'personalNote',
    'isInspiration',
    'language',
    'coverImageId',
    'createdAt',
    'updatedAt',
  ],
  fetchRows: async (userId: string) => {
    const ownedLists = await findListsOwnedByForExport(userId)
    return ownedLists.map(toExportListRow)
  },
}

const tagsEntityDescriptor: ExportEntityDescriptor = {
  filename: 'tags.csv',
  columns: ['id', 'name', 'slug', 'createdAt'],
  fetchRows: async (userId: string) => {
    const createdTags = await findTagsCreatedByUser(userId)
    return createdTags.map(toTagDetail)
  },
}

const listTagsEntityDescriptor: ExportEntityDescriptor = {
  filename: 'list-tags.csv',
  columns: ['listId', 'tagId', 'createdAt', 'updatedAt'],
  fetchRows: async (userId: string) => {
    const rows = await findListTagsForOwner(userId)
    return rows.map(toExportListTagRow)
  },
}

const listUsersEntityDescriptor: ExportEntityDescriptor = {
  filename: 'list-users.csv',
  columns: ['listId', 'role', 'createdAt', 'updatedAt'],
  fetchRows: async (userId: string) => {
    const rows = await findListUsersForExport(userId)
    return rows.map(toExportListUserRow)
  },
}

const listInvitesEntityDescriptor: ExportEntityDescriptor = {
  filename: 'list-invites.csv',
  columns: ['listId', 'invitedEmail', 'role', 'inviteStatus', 'acceptedAt', 'createdAt'],
  fetchRows: async (userId: string) => {
    const rows = await findListInvitesForExport(userId)
    const now = new Date()
    return rows.map((row) => toExportListInviteRow(row, now))
  },
}

const feedbackEntityDescriptor: ExportEntityDescriptor = {
  filename: 'feedback.csv',
  columns: ['id', 'title', 'description', 'context', 'status', 'createdAt', 'updatedAt'],
  fetchRows: async (userId: string) => {
    const rows = await findFeedbackByUser(userId)
    return rows.map(toFeedbackDetail)
  },
}

const reservationsEntityDescriptor: ExportEntityDescriptor = {
  filename: 'my_reservations.csv',
  columns: ['reservationId', 'listItemId', 'listTitle', 'itemName', 'quantityBooked', 'createdAt'],
  fetchRows: async (userId: string) => findReservationsForExport(userId),
}

const reservationDigestsEntityDescriptor: ExportEntityDescriptor = {
  filename: 'reservation-digests.csv',
  columns: ['listId', 'lastSentAt', 'createdAt'],
  fetchRows: async (userId: string) => {
    const rows = await findReservationDigestsForExport(userId)
    return rows.map(toExportReservationDigestRow)
  },
}

const externalAccountsEntityDescriptor: ExportEntityDescriptor = {
  filename: 'external-accounts.csv',
  columns: ['provider', 'providerAccountId', 'createdAt'],
  fetchRows: async (userId: string) => findExternalAccountsForExport(userId),
}

const reportsEntityDescriptor: ExportEntityDescriptor = {
  filename: 'reports.csv',
  columns: ['id', 'targetType', 'targetId', 'reason', 'description', 'status', 'createdAt'],
  fetchRows: async (userId: string) => {
    const rows = await findReportsByUser(userId)
    return rows.map(toExportReportRow)
  },
}

const imagesEntityDescriptor: ExportEntityDescriptor = {
  filename: 'images.csv',
  columns: [
    'id',
    'hash',
    'mime',
    'sizeBytes',
    'width',
    'height',
    'createdAt',
    'urlSm',
    'urlMd',
    'urlLg',
  ],
  fetchRows: async (userId: string) => {
    const rows = await findImagesByUploaderForExport(userId)
    return rows.map((image) => {
      const { urls, ...rest } = toImageDetail(image)
      return { ...rest, urlSm: urls.sm, urlMd: urls.md, urlLg: urls.lg }
    })
  },
}

export const EXPORT_ENTITY_REGISTRY: ExportEntityDescriptor[] = [
  profileEntityDescriptor,
  itemsEntityDescriptor,
  itemSourcesEntityDescriptor,
  itemContributionsEntityDescriptor,
  listItemsEntityDescriptor,
  listsEntityDescriptor,
  tagsEntityDescriptor,
  listTagsEntityDescriptor,
  listUsersEntityDescriptor,
  listInvitesEntityDescriptor,
  feedbackEntityDescriptor,
  reservationsEntityDescriptor,
  reservationDigestsEntityDescriptor,
  externalAccountsEntityDescriptor,
  reportsEntityDescriptor,
  imagesEntityDescriptor,
]
