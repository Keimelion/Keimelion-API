import {
  and,
  asc,
  count,
  desc,
  eq,
  gt,
  inArray,
  lte,
  ne,
  notInArray,
  or,
  type SQL,
} from 'drizzle-orm'
import { db } from '../../client.js'
import type { DbTransaction } from '../../client.js'
import { getOffset } from '../../../shared/utils/pagination.js'
import { InviteStatuses } from '@keimelion/sdk/enums'
import type { InviteStatus } from '@keimelion/sdk/enums'
import type { PaginationQueryParsed } from '@keimelion/sdk/schemas'
import { listInvites } from './list-invites.schema.js'
import type { ListInvite } from './list-invites.schema.js'
import { selectActiveAccountIds, selectBannedAccountEmails } from '../users/users.repository.js'
import type { List } from '../lists/lists.schema.js'
import type { UserRowWithAvatar } from '../../../shared/types/user.js'
import type { ReceivedInviteRow } from '../../../shared/types/collaborator.js'

type DbOrTx = typeof db | Parameters<Parameters<typeof db.transaction>[0]>[0]

const RECEIVED_INVITE_RELATIONS = {
  list: true,
  invitedByUser: { with: { avatarImage: true } },
} as const

export interface ListInviteWithRelationsRow extends ListInvite {
  list: List
  invitedByUser: UserRowWithAvatar | null
  acceptedByUser: UserRowWithAvatar | null
}

// The invitee-side lookups only see invitations whose inviter's account is active: an invitation
// sent by a banned account stops working (shadow ban) and answers like an unknown one.
function isSentByActiveAccount(): SQL {
  return inArray(listInvites.invitedByUserId, selectActiveAccountIds())
}

export function findInviteByTokenHash(tokenHash: string): Promise<ListInvite | undefined> {
  return db.query.listInvites.findFirst({
    where: and(eq(listInvites.inviteTokenHash, tokenHash), isSentByActiveAccount()),
  })
}

export function findInviteById(inviteId: string): Promise<ListInvite | undefined> {
  return db.query.listInvites.findFirst({
    where: and(eq(listInvites.id, inviteId), isSentByActiveAccount()),
  })
}

export function findInviteByTokenHashWithListAndInviter(
  tokenHash: string,
): Promise<ReceivedInviteRow | undefined> {
  return db.query.listInvites.findFirst({
    where: and(eq(listInvites.inviteTokenHash, tokenHash), isSentByActiveAccount()),
    with: RECEIVED_INVITE_RELATIONS,
  })
}

// invitedEmail is stored lowercased (create request schema): the caller passes a lowercased email
// and the plain equality keeps idx_list_invites_invited_email usable.
export function findActivePendingInvitesForEmail(
  invitedEmail: string,
  pagination: PaginationQueryParsed,
  now: Date,
): Promise<ReceivedInviteRow[]> {
  return db.query.listInvites.findMany({
    where: buildActivePendingForEmailWhere(invitedEmail, now),
    orderBy: [desc(listInvites.createdAt), desc(listInvites.id)],
    limit: pagination.limit,
    offset: getOffset(pagination),
    with: RECEIVED_INVITE_RELATIONS,
  })
}

export async function countActivePendingInvitesForEmail(
  invitedEmail: string,
  now: Date,
): Promise<number> {
  const [row] = await db
    .select({ count: count() })
    .from(listInvites)
    .where(buildActivePendingForEmailWhere(invitedEmail, now))
  return row?.count ?? 0
}

// Pending invitations, expired ones included: the ones the owner can still resend or revoke. An
// invitation addressed to a banned account is hidden from the members (shadow ban).
export function findOpenInvitesForLists(listIds: string[]): Promise<ListInvite[]> {
  if (listIds.length === 0) return Promise.resolve([])
  return db.query.listInvites.findMany({
    where: and(
      inArray(listInvites.listId, listIds),
      eq(listInvites.inviteStatus, InviteStatuses.PENDING),
      notInArray(listInvites.invitedEmail, selectBannedAccountEmails()),
    ),
    orderBy: [asc(listInvites.createdAt)],
  })
}

export function findExpiredInviteForEmail(
  listId: string,
  invitedEmail: string,
  now: Date,
): Promise<ListInvite | undefined> {
  return db.query.listInvites.findFirst({
    where: and(
      eq(listInvites.listId, listId),
      eq(listInvites.invitedEmail, invitedEmail),
      isExpiredPending(now),
    ),
    orderBy: [desc(listInvites.updatedAt)],
  })
}

// Meant to run under the list row lock (lockList): the caller's own invitation is excluded.
export async function hasOtherActivePendingInvite(
  listId: string,
  inviteId: string,
  now: Date,
  tx: DbTransaction,
): Promise<boolean> {
  const row = await tx.query.listInvites.findFirst({
    columns: { id: true },
    where: and(eq(listInvites.listId, listId), ne(listInvites.id, inviteId), isActivePending(now)),
  })
  return row !== undefined
}

export interface InsertListInviteInput {
  listId: string
  invitedByUserId: string
  invitedEmail: string
  inviteTokenHash: string
  inviteTokenExpiresAt: Date
}

export async function insertListInvite(
  input: InsertListInviteInput,
  tx: DbTransaction,
): Promise<ListInvite | undefined> {
  const [row] = await tx
    .insert(listInvites)
    .values({
      listId: input.listId,
      invitedByUserId: input.invitedByUserId,
      invitedEmail: input.invitedEmail,
      inviteTokenHash: input.inviteTokenHash,
      inviteTokenExpiresAt: input.inviteTokenExpiresAt,
    })
    .returning()
  return row
}

export function findInviteByIdForList(
  inviteId: string,
  listId: string,
): Promise<ListInvite | undefined> {
  return db.query.listInvites.findFirst({
    where: and(eq(listInvites.id, inviteId), eq(listInvites.listId, listId)),
  })
}

interface InviteTokenRotation {
  inviteTokenHash: string
  inviteTokenExpiresAt: Date
}

// Atomic resend: a pending invitation is rotated only outside the resend cooldown (last sent, i.e.
// updatedAt, before `lastSentBefore`); an expired one has no cooldown. A concurrent resend,
// accept, decline or revoke makes the WHERE miss and returns undefined.
export async function rotateInviteToken(
  inviteId: string,
  listId: string,
  rotation: InviteTokenRotation,
  window: { now: Date; lastSentBefore: Date },
  tx: DbTransaction,
): Promise<ListInvite | undefined> {
  const [row] = await tx
    .update(listInvites)
    .set({
      inviteTokenHash: rotation.inviteTokenHash,
      inviteTokenExpiresAt: rotation.inviteTokenExpiresAt,
    })
    .where(
      and(
        eq(listInvites.id, inviteId),
        eq(listInvites.listId, listId),
        eq(listInvites.inviteStatus, InviteStatuses.PENDING),
        or(
          lte(listInvites.inviteTokenExpiresAt, window.now),
          lte(listInvites.updatedAt, window.lastSentBefore),
        ),
      ),
    )
    .returning()
  return row
}

type PendingInviteTransition = Partial<
  Pick<typeof listInvites.$inferInsert, 'inviteStatus' | 'acceptedByUserId' | 'acceptedAt'>
>

interface PendingInviteTransitionOptions {
  listId?: string
  unexpiredAt?: Date
  tx?: DbOrTx
}

// Atomic claim: the WHERE narrows to "still pending" (optionally scoped to a list and still
// unexpired at `unexpiredAt`), so a concurrent accept / decline / revoke / expiry loses the race
// and returns undefined. Callers treat `undefined` as "resolved between read and write".
export async function transitionPendingInvite(
  inviteId: string,
  set: PendingInviteTransition,
  options: PendingInviteTransitionOptions = {},
): Promise<ListInvite | undefined> {
  const executor = options.tx ?? db
  const [row] = await executor
    .update(listInvites)
    .set(set)
    .where(
      and(
        eq(listInvites.id, inviteId),
        eq(listInvites.inviteStatus, InviteStatuses.PENDING),
        options.listId === undefined ? undefined : eq(listInvites.listId, options.listId),
        options.unexpiredAt === undefined
          ? undefined
          : gt(listInvites.inviteTokenExpiresAt, options.unexpiredAt),
      ),
    )
    .returning()
  return row
}

export interface ListInviteFilters {
  inviteStatus?: InviteStatus | undefined
}

export function findAllListInvites(
  pagination: PaginationQueryParsed,
  filters: ListInviteFilters,
  now: Date,
): Promise<ListInviteWithRelationsRow[]> {
  const offset = getOffset(pagination)
  return db.query.listInvites.findMany({
    where: buildInviteWhere(filters, now),
    orderBy: [desc(listInvites.createdAt)],
    limit: pagination.limit,
    offset,
    with: {
      list: true,
      invitedByUser: { with: { avatarImage: true } },
      acceptedByUser: { with: { avatarImage: true } },
    },
  })
}

export async function countListInvites(filters: ListInviteFilters, now: Date): Promise<number> {
  const [row] = await db
    .select({ count: count() })
    .from(listInvites)
    .where(buildInviteWhere(filters, now))
  return row?.count ?? 0
}

// Declined and revoked rows carry the invitee's email with no further purpose: purged once
// their resolution (updatedAt) is older than the caller's cutoff. Accepted rows go with the
// membership (see deleteAcceptedListInvitesForUser).
export async function deleteResolvedListInvitesOlderThan(cutoff: Date): Promise<number> {
  const deleted = await db
    .delete(listInvites)
    .where(
      and(
        inArray(listInvites.inviteStatus, [InviteStatuses.DECLINED, InviteStatuses.REVOKED]),
        lte(listInvites.updatedAt, cutoff),
      ),
    )
    .returning({ id: listInvites.id })
  return deleted.length
}

// Once the membership is gone (removed or left), the accepted invite only retains the
// invitee's email: deleted alongside the list_users row.
export async function deleteAcceptedListInvitesForUser(
  listId: string,
  userId: string,
  tx?: DbOrTx,
): Promise<void> {
  const executor = tx ?? db
  await executor
    .delete(listInvites)
    .where(
      and(
        eq(listInvites.listId, listId),
        eq(listInvites.acceptedByUserId, userId),
        eq(listInvites.inviteStatus, InviteStatuses.ACCEPTED),
      ),
    )
}

function buildActivePendingForEmailWhere(invitedEmail: string, now: Date): SQL | undefined {
  return and(
    eq(listInvites.invitedEmail, invitedEmail),
    isActivePending(now),
    isSentByActiveAccount(),
  )
}

// `expired` is never stored: the stored rows behind each exposed status (resolveInviteStatus).
function buildInviteWhere(filters: ListInviteFilters, now: Date): SQL | undefined {
  if (filters.inviteStatus === undefined) return undefined
  if (filters.inviteStatus === InviteStatuses.EXPIRED) return isExpiredPending(now)
  if (filters.inviteStatus === InviteStatuses.PENDING) return isActivePending(now)
  return eq(listInvites.inviteStatus, filters.inviteStatus)
}

function isActivePending(now: Date): SQL | undefined {
  return and(
    eq(listInvites.inviteStatus, InviteStatuses.PENDING),
    gt(listInvites.inviteTokenExpiresAt, now),
  )
}

function isExpiredPending(now: Date): SQL | undefined {
  return and(
    eq(listInvites.inviteStatus, InviteStatuses.PENDING),
    lte(listInvites.inviteTokenExpiresAt, now),
  )
}
