import { and, desc, eq, inArray, or, sql } from 'drizzle-orm'
import { db } from '../../../db/client.js'
import { feedback } from '../../../db/entities/feedback/feedback.schema.js'
import { images } from '../../../db/entities/images/images.schema.js'
import { items } from '../../../db/entities/items/items.schema.js'
import { itemSources } from '../../../db/entities/item-sources/item-sources.schema.js'
import { itemContributions } from '../../../db/entities/item-contributions/item-contributions.schema.js'
import { listUsers } from '../../../db/entities/list-users/list-users.schema.js'
import { listInvites } from '../../../db/entities/list-invites/list-invites.schema.js'
import { listItems } from '../../../db/entities/list-items/list-items.schema.js'
import { reservedTotalExtras } from '../../../db/entities/list-items/list-items.repository.js'
import { listTags } from '../../../db/entities/list-tags/list-tags.schema.js'
import { lists } from '../../../db/entities/lists/lists.schema.js'
import { reservations } from '../../../db/entities/reservations/reservations.schema.js'
import { reservationDigests } from '../../../db/entities/reservation-digests/reservation-digests.schema.js'
import { externalAccounts } from '../../../db/entities/external-accounts/external-accounts.schema.js'
import { reports } from '../../../db/entities/reports/reports.schema.js'
import { tags } from '../../../db/entities/tags/tags.schema.js'
import { users } from '../../../db/entities/users/users.schema.js'
import { CONTRIBUTOR_ROLE_VALUES, ListUserRoles } from '@keimelion/sdk/enums'
import type { Feedback } from '../../../db/entities/feedback/feedback.schema.js'
import type { Image } from '../../../db/entities/images/images.schema.js'
import { resolveListItemName } from '../../../shared/types/item.js'
import type { ItemRowWithImage, ListItemRowWithReservedTotal } from '../../../shared/types/item.js'
import type { ItemSource } from '../../../db/entities/item-sources/item-sources.schema.js'
import type { ItemContribution } from '../../../db/entities/item-contributions/item-contributions.schema.js'
import type { ListUser } from '../../../db/entities/list-users/list-users.schema.js'
import type { ListInvite } from '../../../db/entities/list-invites/list-invites.schema.js'
import type { ListTag } from '../../../db/entities/list-tags/list-tags.schema.js'
import type { List } from '../../../db/entities/lists/lists.schema.js'
import type { Tag } from '../../../db/entities/tags/tags.schema.js'
import type { Report } from '../../../db/entities/reports/reports.schema.js'
import type { ReservationDigest } from '../../../db/entities/reservation-digests/reservation-digests.schema.js'
import type { ExternalAccount } from '../../../db/entities/external-accounts/external-accounts.schema.js'

export async function findItemsByCreator(userId: string): Promise<ItemRowWithImage[]> {
  return db.query.items.findMany({
    where: eq(items.createdByUserId, userId),
    with: { image: true },
  })
}

export async function findItemSourcesByCreator(userId: string): Promise<ItemSource[]> {
  return db.query.itemSources.findMany({
    where: eq(itemSources.createdByUserId, userId),
  })
}

export type ItemContributionExportSourceRow = Pick<
  ItemContribution,
  'id' | 'itemId' | 'action' | 'changes' | 'createdAt'
>

export async function findItemContributionsByUser(
  userId: string,
): Promise<ItemContributionExportSourceRow[]> {
  return db.query.itemContributions.findMany({
    where: eq(itemContributions.userId, userId),
    columns: { id: true, itemId: true, action: true, changes: true, createdAt: true },
    orderBy: [desc(itemContributions.createdAt), desc(itemContributions.id)],
  })
}

export async function findListItemsForExport(
  userId: string,
): Promise<ListItemRowWithReservedTotal[]> {
  const contributorListIds = db
    .select({ id: listUsers.listId })
    .from(listUsers)
    .where(and(eq(listUsers.userId, userId), inArray(listUsers.role, [...CONTRIBUTOR_ROLE_VALUES])))
  return db.query.listItems.findMany({
    where: or(inArray(listItems.listId, contributorListIds), eq(listItems.addedByUserId, userId)),
    extras: reservedTotalExtras,
  })
}

function ownedListIds(userId: string) {
  return db
    .select({ id: listUsers.listId })
    .from(listUsers)
    .where(and(eq(listUsers.userId, userId), eq(listUsers.role, ListUserRoles.OWNER)))
}

export async function findListsOwnedByForExport(userId: string): Promise<List[]> {
  return db.query.lists.findMany({
    where: inArray(lists.id, ownedListIds(userId)),
  })
}

export async function findTagsCreatedByUser(userId: string): Promise<Tag[]> {
  return db.query.tags.findMany({
    where: eq(tags.createdByUserId, userId),
  })
}

export async function findFeedbackByUser(userId: string): Promise<Feedback[]> {
  return db.query.feedback.findMany({
    where: eq(feedback.userId, userId),
  })
}

export async function findImagesByUploaderForExport(userId: string): Promise<Image[]> {
  return db.query.images.findMany({
    where: eq(images.uploadedBy, userId),
  })
}

export async function findListTagsForOwner(userId: string): Promise<ListTag[]> {
  return db.query.listTags.findMany({
    where: inArray(listTags.listId, ownedListIds(userId)),
  })
}

// Owner and editors of the user's own lists + the user's memberships on other people's lists, viewed
// lists included. The viewers of the user's own lists are never revealed.
export async function findListUsersForExport(userId: string): Promise<ListUser[]> {
  return db.query.listUsers.findMany({
    where: or(
      and(
        inArray(listUsers.listId, ownedListIds(userId)),
        inArray(listUsers.role, [...CONTRIBUTOR_ROLE_VALUES]),
      ),
      eq(listUsers.userId, userId),
    ),
  })
}

// Invites sent on the user's lists + invites the user received (by email) or accepted.
export async function findListInvitesForExport(userId: string): Promise<ListInvite[]> {
  // Built with the query builder (not a raw sql template): the relational API would rewrite
  // `users.*` columns of a raw template to the outer `listInvites` alias.
  const userEmail = db
    .select({ email: sql<string>`lower(${users.email})` })
    .from(users)
    .where(eq(users.id, userId))
  return db.query.listInvites.findMany({
    where: or(
      inArray(listInvites.listId, ownedListIds(userId)),
      eq(listInvites.acceptedByUserId, userId),
      inArray(listInvites.invitedEmail, userEmail),
    ),
  })
}

export interface ReservationExportRow {
  reservationId: string
  listItemId: string
  listTitle: string
  itemName: string
  quantityBooked: number
  createdAt: Date
}

export async function findReservationsForExport(userId: string): Promise<ReservationExportRow[]> {
  const rows = await db.query.reservations.findMany({
    where: eq(reservations.userId, userId),
    orderBy: desc(reservations.createdAt),
    with: {
      listItem: {
        with: {
          list: { columns: { title: true } },
          item: { columns: { name: true } },
        },
      },
    },
  })

  return rows.map((row) => ({
    reservationId: row.id,
    listItemId: row.listItemId,
    listTitle: row.listItem.list.title,
    itemName: resolveListItemName(row.listItem),
    quantityBooked: row.quantityBooked,
    createdAt: row.createdAt,
  }))
}

export function findReservationDigestsForExport(userId: string): Promise<ReservationDigest[]> {
  return db.query.reservationDigests.findMany({
    where: eq(reservationDigests.userId, userId),
    orderBy: desc(reservationDigests.lastSentAt),
  })
}

export type ExternalAccountExportRow = Pick<
  ExternalAccount,
  'provider' | 'providerAccountId' | 'createdAt'
>

export function findExternalAccountsForExport(userId: string): Promise<ExternalAccountExportRow[]> {
  return db.query.externalAccounts.findMany({
    where: eq(externalAccounts.userId, userId),
    columns: { provider: true, providerAccountId: true, createdAt: true },
    orderBy: desc(externalAccounts.createdAt),
  })
}

export type ReportExportSourceRow = Pick<
  Report,
  'id' | 'targetType' | 'targetId' | 'reason' | 'description' | 'reportStatus' | 'createdAt'
>

// Only reports filed by the user: reports about the user belong to the reporters, and the
// moderation fields (snapshot, admin note, reviewer) are never selected.
export async function findReportsByUser(userId: string): Promise<ReportExportSourceRow[]> {
  return db.query.reports.findMany({
    where: eq(reports.userId, userId),
    columns: {
      id: true,
      targetType: true,
      targetId: true,
      reason: true,
      description: true,
      reportStatus: true,
      createdAt: true,
    },
    orderBy: desc(reports.createdAt),
  })
}
