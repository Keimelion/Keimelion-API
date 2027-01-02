import type { DbTransaction } from '../../client.js'
import { and, eq, isNotNull, isNull, sql } from 'drizzle-orm'
import type { SQL, SQLWrapper } from 'drizzle-orm'
import { db } from '../../../db/client.js'
import { users } from './users.schema.js'
import type { User } from './users.schema.js'
import { userDeletionAudit } from '../user-deletion-audit/user-deletion-audit.schema.js'
import { UserStatuses } from '@keimelion/sdk/enums'
import type { DeletionReason, UserStatus } from '@keimelion/sdk/enums'
import type { UserRowWithAvatar } from '../../../shared/types/user.js'
import { buildStatusAfterActivity } from './users.status.js'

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

// Locks the account matching the condition until the transaction ends and resolves its id, or null.
// The condition is checked on the locked row, so it still holds for the writes that follow. NO KEY
// UPDATE: the FK checks of rows inserted under the account (KEY SHARE) are not blocked.
export async function lockUser(
  condition: SQL | undefined,
  tx: DbTransaction,
): Promise<string | null> {
  const [user] = await tx.select({ id: users.id }).from(users).where(condition).for('no key update')
  return user?.id ?? null
}

// Same lock, for a write followed by an email to the account.
export async function lockMailRecipient(
  condition: SQL | undefined,
  tx: DbTransaction,
): Promise<Pick<User, 'id' | 'email' | 'username'> | null> {
  const [user] = await tx
    .select({ id: users.id, email: users.email, username: users.username })
    .from(users)
    .where(condition)
    .for('no key update')
  return user ?? null
}

// Same lock, for a write that depends on how the user signs in: the values hold until the transaction ends.
export async function lockSignInState(
  condition: SQL | undefined,
  tx: DbTransaction,
): Promise<Pick<User, 'emailVerifiedAt' | 'passwordHash'> | null> {
  const [user] = await tx
    .select({ emailVerifiedAt: users.emailVerifiedAt, passwordHash: users.passwordHash })
    .from(users)
    .where(condition)
    .for('no key update')
  return user ?? null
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
      avatarImageId: null,
      passwordHash: null,
      deletedAt: new Date(),
      userStatus: SOFT_DELETED_STATUS,
    })
    .where(eq(users.id, userId))
    .returning()
  return user
}

export async function softDeleteUser(userId: string, tx: DbTransaction): Promise<User | undefined> {
  const [user] = await tx
    .update(users)
    .set({ deletedAt: new Date(), userStatus: SOFT_DELETED_STATUS })
    .where(eq(users.id, userId))
    .returning()

  return user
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

export async function updatePasswordHash(
  userId: string,
  hash: string,
  tx?: DbTransaction,
): Promise<void> {
  const client = tx ?? db
  await client.update(users).set({ passwordHash: hash }).where(eq(users.id, userId))
}
