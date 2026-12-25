import type { DbTransaction } from '../../client.js'
import { and, eq, isNotNull, isNull, lt, sql } from 'drizzle-orm'
import type { SQL, SQLWrapper } from 'drizzle-orm'
import { db } from '../../../db/client.js'
import { users } from './users.schema.js'
import type { User } from './users.schema.js'
import { userDeletionAudit } from '../user-deletion-audit/user-deletion-audit.schema.js'
import { UserStatuses } from '@keimelion/sdk/enums'
import type { DeletionReason, UserStatus } from '@keimelion/sdk/enums'
import type { UserRowWithAvatar } from '../../../shared/types/user.js'
import { buildStatusAfterActivity } from './users.status.js'
import { CLEARED_EMAIL_CHANGE } from './users.email-change.js'
import { CLEARED_EMAIL_VERIFY_TOKEN } from './users.email-verification.js'

const HARD_DELETE_BATCH_SIZE = 100

// deletedAt ranks first in the status precedence: a soft delete needs no other field to set it
const SOFT_DELETED_STATUS = UserStatuses.PENDING_DELETION

interface EligibleUser {
  user: User
  reason: DeletionReason
}

interface DeletionAuditInput {
  userId: string
  email: string
  deletedAt: Date | null
  reason: DeletionReason
}

// Shadow ban (KEI-241): what a deleted or banned account owns or sends stays hidden from everyone else.
export function selectActiveAccountIds(): SQLWrapper {
  return db
    .select({ id: users.id })
    .from(users)
    .where(and(isNull(users.deletedAt), isNull(users.bannedAt)))
}

export function selectBannedAccountEmails(): SQLWrapper {
  return db
    .select({ email: sql<string>`lower(${users.email})` })
    .from(users)
    .where(isNotNull(users.bannedAt))
}

export function findUserById(id: string): Promise<User | undefined> {
  return db.query.users.findFirst({ where: eq(users.id, id) })
}

export function findUserByIdWithAvatar(id: string): Promise<UserRowWithAvatar | undefined> {
  return db.query.users.findFirst({
    where: eq(users.id, id),
    with: { avatarImage: true },
  })
}

export async function anonymizeUser(
  tx: DbTransaction,
  userId: string,
  anonymizedEmail: string,
): Promise<User | undefined> {
  const [user] = await tx
    .update(users)
    .set({
      email: anonymizedEmail,
      username: null,
      firstName: null,
      lastName: null,
      avatarImageId: null,
      passwordHash: null,
      ...CLEARED_EMAIL_VERIFY_TOKEN,
      ...CLEARED_EMAIL_CHANGE,
      deletedAt: new Date(),
      userStatus: SOFT_DELETED_STATUS,
    })
    .where(eq(users.id, userId))
    .returning()
  return user
}

export async function softDeleteUser(userId: string): Promise<User | undefined> {
  const [user] = await db
    .update(users)
    .set({
      ...CLEARED_EMAIL_VERIFY_TOKEN,
      ...CLEARED_EMAIL_CHANGE,
      deletedAt: new Date(),
      userStatus: SOFT_DELETED_STATUS,
    })
    .where(eq(users.id, userId))
    .returning()

  return user
}

// RGPD data minimisation: an expired verify-email token is dead, whether the account verified or not
export async function clearExpiredEmailVerifyTokens(now: Date): Promise<number> {
  const clearedRows = await db
    .update(users)
    .set(CLEARED_EMAIL_VERIFY_TOKEN)
    .where(lt(users.emailVerifyTokenExpiresAt, now))
    .returning({ id: users.id })
  return clearedRows.length
}

// RGPD data minimisation: an address the user never confirmed is not kept past its link
export async function clearExpiredEmailChanges(now: Date): Promise<number> {
  const clearedRows = await db
    .update(users)
    .set(CLEARED_EMAIL_CHANGE)
    .where(lt(users.emailChangeTokenExpiresAt, now))
    .returning({ id: users.id })
  return clearedRows.length
}

export async function findUsersEligibleForHardDelete(graceDays: number): Promise<EligibleUser[]> {
  const softDeleted = await db.query.users.findMany({
    where: and(
      isNotNull(users.deletedAt),
      sql`${users.deletedAt} < now() - make_interval(days => ${graceDays})`,
    ),
    limit: HARD_DELETE_BATCH_SIZE,
  })

  const inactive = await db.query.users.findMany({
    where: and(
      isNull(users.deletedAt),
      sql`COALESCE(${users.lastActiveAt}, ${users.createdAt}) < now() - interval '24 months'`,
    ),
    limit: HARD_DELETE_BATCH_SIZE,
  })

  const softDeletedEntries: EligibleUser[] = softDeleted.map((user) => ({
    user,
    reason: 'soft_delete_grace',
  }))

  const inactiveEntries: EligibleUser[] = inactive.map((user) => ({
    user,
    reason: 'inactive_24mo',
  }))

  return [...softDeletedEntries, ...inactiveEntries]
}

export async function hardDeleteUser(userId: string, tx: DbTransaction): Promise<void> {
  await tx.delete(users).where(eq(users.id, userId))
}

export async function insertDeletionAudit(
  tx: DbTransaction,
  input: DeletionAuditInput,
): Promise<void> {
  await tx.insert(userDeletionAudit).values(input)
}

// Completes the row written by the deletion request; only accounts without one get a new row.
export async function recordHardDeletionAudit(
  tx: DbTransaction,
  input: DeletionAuditInput,
): Promise<void> {
  const hardDeletedAt = new Date()
  await tx
    .insert(userDeletionAudit)
    .values({ ...input, hardDeletedAt })
    .onConflictDoUpdate({ target: userDeletionAudit.userId, set: { hardDeletedAt } })
}

export async function updateLastActiveAt(userId: string): Promise<void> {
  await db.execute(
    sql`UPDATE users SET last_active_at = now(), user_status = ${buildStatusAfterActivity()} WHERE id = ${userId} AND (last_active_at IS NULL OR last_active_at < now() - interval '1 hour')`,
  )
}

export function buildActivityFields(): { lastActiveAt: Date; userStatus: SQL<UserStatus> } {
  return { lastActiveAt: new Date(), userStatus: buildStatusAfterActivity() }
}

export async function markInactiveUsers(inactiveBefore: Date): Promise<number> {
  const updated = await db
    .update(users)
    .set({ userStatus: UserStatuses.INACTIVE })
    .where(
      and(
        eq(users.userStatus, UserStatuses.ACTIVE),
        sql`COALESCE(${users.lastActiveAt}, ${users.createdAt}) < ${inactiveBefore.toISOString()}::timestamptz`,
      ),
    )
    .returning({ id: users.id })
  return updated.length
}

// A new password cancels a pending email change: it is how the owner stops a change they did not ask for.
export async function updatePasswordHash(
  userId: string,
  hash: string,
  tx?: DbTransaction,
): Promise<void> {
  const client = tx ?? db
  await client
    .update(users)
    .set({ passwordHash: hash, ...CLEARED_EMAIL_CHANGE })
    .where(eq(users.id, userId))
}
