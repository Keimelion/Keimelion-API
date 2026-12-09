import { and, count, eq, gt, inArray, isNotNull, isNull, lte, ne, or, sql } from 'drizzle-orm'
import { CONTRIBUTOR_ROLE_VALUES, ListUserRoles } from '@keimelion/sdk/enums'
import type { Locale } from '@keimelion/sdk/enums'
import { db } from '../../client.js'
import { EMAIL_DEFAULT_LOCALE } from '../../../shared/mail/mail.locale.js'
import { listItems } from '../list-items/list-items.schema.js'
import { listUsers } from '../list-users/list-users.schema.js'
import { lists } from '../lists/lists.schema.js'
import { reservations } from '../reservations/reservations.schema.js'
import { users } from '../users/users.schema.js'
import { reservationDigests } from './reservation-digests.schema.js'

export interface DueReservationDigest {
  listId: string
  listTitle: string
  userId: string
  email: string
  locale: Locale
  reservationCount: number
}

export interface ReservationDigestKey {
  listId: string
  userId: string
}

export interface ReservationDigestWindow {
  sentAt: Date
  periodStart: Date
}

// One row per (list, owner or editor who opted in) with reservations created since their last
// digest on that list, or within the period for a first digest, up to sentAt: a reservation made
// after it is left to the next digest, which counts from lastSentAt = sentAt, so none is counted twice.
// A recipient's own reservations are not news to them: their SELF reservations, and for the owner
// the proxy ones (no user, no guest token), which only the owner can create.
// Deleted lists and deleted, banned or unverified accounts are skipped.
export function findDueReservationDigests(
  window: ReservationDigestWindow,
): Promise<DueReservationDigest[]> {
  const { sentAt, periodStart } = window
  const countedSince = sql`COALESCE(${reservationDigests.lastSentAt}, ${periodStart.toISOString()}::timestamptz)`
  return db
    .select({
      listId: lists.id,
      listTitle: lists.title,
      userId: users.id,
      email: users.email,
      locale: sql<Locale>`COALESCE(${users.locale}, ${EMAIL_DEFAULT_LOCALE})`,
      reservationCount: count(reservations.id),
    })
    .from(listUsers)
    .innerJoin(users, eq(users.id, listUsers.userId))
    .innerJoin(lists, eq(lists.id, listUsers.listId))
    .innerJoin(listItems, eq(listItems.listId, lists.id))
    .innerJoin(reservations, eq(reservations.listItemId, listItems.id))
    .leftJoin(
      reservationDigests,
      and(eq(reservationDigests.listId, lists.id), eq(reservationDigests.userId, users.id)),
    )
    .where(
      and(
        inArray(listUsers.role, [...CONTRIBUTOR_ROLE_VALUES]),
        eq(users.isGiftReservedEmailOptedIn, true),
        isNull(users.deletedAt),
        isNull(users.bannedAt),
        isNotNull(users.emailVerifiedAt),
        isNull(lists.deletedAt),
        or(isNull(reservationDigests.lastSentAt), lte(reservationDigests.lastSentAt, periodStart)),
        gt(reservations.createdAt, countedSince),
        lte(reservations.createdAt, sentAt),
        or(isNull(reservations.userId), ne(reservations.userId, users.id)),
        or(
          isNotNull(reservations.userId),
          isNotNull(reservations.anonymousTokenHash),
          ne(listUsers.role, ListUserRoles.OWNER),
        ),
      ),
    )
    .groupBy(lists.id, users.id)
}

// Claims the digests in one statement: a pair whose digest was sent after periodStart (another run
// got there first) is not updated, hence not returned, so a digest goes out at most once a period.
export async function claimReservationDigests(
  keys: ReservationDigestKey[],
  window: ReservationDigestWindow,
): Promise<ReservationDigestKey[]> {
  if (keys.length === 0) return []

  return db
    .insert(reservationDigests)
    .values(keys.map((key) => ({ ...key, lastSentAt: window.sentAt })))
    .onConflictDoUpdate({
      target: [reservationDigests.listId, reservationDigests.userId],
      set: { lastSentAt: window.sentAt, updatedAt: window.sentAt },
      setWhere: lte(reservationDigests.lastSentAt, window.periodStart),
    })
    .returning({ listId: reservationDigests.listId, userId: reservationDigests.userId })
}

// Turning the digest back on starts afresh: without its row, the next digest only counts the last
// period, never the reservations made while the user had opted out.
export async function deleteReservationDigestsByUserId(userId: string): Promise<void> {
  await db.delete(reservationDigests).where(eq(reservationDigests.userId, userId))
}
