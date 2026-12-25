import { and, eq, gt, lt } from 'drizzle-orm'
import { db } from '../../client.js'
import type { DbTransaction } from '../../client.js'
import type { UserTokenType } from '../../../shared/enums/user-token-type.js'
import type { UserTokenRowWithUser } from '../../../shared/types/user-token.js'
import { lockUser } from '../users/users.repository.js'
import { users } from '../users/users.schema.js'
import { userTokens } from './user-tokens.schema.js'
import type { UserToken } from './user-tokens.schema.js'

export type NewUserToken = Pick<UserToken, 'userId' | 'type' | 'tokenHash' | 'expiresAt'>

type UserTokenKey = Pick<UserToken, 'userId' | 'type' | 'tokenHash'>

// Lock order of every transaction that writes both: email_change_requests, then users, then
// user_tokens. Another order could deadlock.

export function findLiveUserTokenWithUser(
  type: UserTokenType,
  tokenHash: string,
  now: Date,
): Promise<UserTokenRowWithUser | undefined> {
  return db.query.userTokens.findFirst({
    where: and(
      eq(userTokens.type, type),
      eq(userTokens.tokenHash, tokenHash),
      gt(userTokens.expiresAt, now),
    ),
    with: { user: true },
  })
}

// Replaces the previous token of the same type, whose link stops working.
export async function saveUserToken(token: NewUserToken, tx?: DbTransaction): Promise<void> {
  const { tokenHash, expiresAt } = token
  await (tx ?? db)
    .insert(userTokens)
    .values(token)
    .onConflictDoUpdate({
      target: [userTokens.userId, userTokens.type],
      set: { tokenHash, expiresAt },
    })
}

// Same, unless the previous token expires at replaceableBefore or later. Resolves whether the token
// was saved. One statement: of two concurrent calls, the second one sees the token of the first.
export async function saveUserTokenIfStale(
  token: NewUserToken,
  replaceableBefore: Date,
  tx: DbTransaction,
): Promise<boolean> {
  const { tokenHash, expiresAt } = token
  const saved = await tx
    .insert(userTokens)
    .values(token)
    .onConflictDoUpdate({
      target: [userTokens.userId, userTokens.type],
      set: { tokenHash, expiresAt },
      setWhere: lt(userTokens.expiresAt, replaceableBefore),
    })
    .returning({ userId: userTokens.userId })
  return saved.length > 0
}

// Resolves false when the link was used, replaced or cancelled, or has expired: of two uses racing on
// the same link, one wins. The caller then writes to the account, so the account is locked first.
export async function consumeUserToken(
  { userId, type, tokenHash }: UserTokenKey,
  now: Date,
  tx: DbTransaction,
): Promise<boolean> {
  await lockUser(eq(users.id, userId), tx)
  const consumed = await tx
    .delete(userTokens)
    .where(
      and(
        eq(userTokens.userId, userId),
        eq(userTokens.type, type),
        eq(userTokens.tokenHash, tokenHash),
        gt(userTokens.expiresAt, now),
      ),
    )
    .returning({ userId: userTokens.userId })
  return consumed.length > 0
}

export async function deleteUserToken(
  userId: string,
  type: UserTokenType,
  tx: DbTransaction,
): Promise<void> {
  await tx.delete(userTokens).where(and(eq(userTokens.userId, userId), eq(userTokens.type, type)))
}

export async function deleteUserTokensOfEveryType(
  userId: string,
  tx: DbTransaction,
): Promise<void> {
  await tx.delete(userTokens).where(eq(userTokens.userId, userId))
}

export async function deleteExpiredUserTokens(now: Date): Promise<number> {
  const deleted = await db
    .delete(userTokens)
    .where(lt(userTokens.expiresAt, now))
    .returning({ userId: userTokens.userId })
  return deleted.length
}
