import { and, eq, gt, lt, ne } from 'drizzle-orm'
import { db } from '../../client.js'
import type { DbTransaction } from '../../client.js'
import { emailChangeRequests } from './email-change-requests.schema.js'
import type { EmailChangeRequest } from './email-change-requests.schema.js'

type NewEmailChangeRequest = Pick<
  EmailChangeRequest,
  'userId' | 'newEmail' | 'tokenHash' | 'expiresAt'
>

export async function isEmailRequestedByAnotherUser(
  email: string,
  userId: string,
  now: Date,
): Promise<boolean> {
  const request = await db.query.emailChangeRequests.findFirst({
    where: and(
      eq(emailChangeRequests.newEmail, email),
      ne(emailChangeRequests.userId, userId),
      gt(emailChangeRequests.expiresAt, now),
    ),
  })
  return request !== undefined
}

// Replaces the previous request of the account, whose link stops working. The unique address ignores
// expiry: an expired request of another account is deleted first, so it never blocks the address.
export async function saveEmailChangeRequest(
  { userId, newEmail, tokenHash, expiresAt }: NewEmailChangeRequest,
  now: Date,
): Promise<void> {
  await db.transaction(async (tx) => {
    await tx
      .delete(emailChangeRequests)
      .where(
        and(
          eq(emailChangeRequests.newEmail, newEmail),
          ne(emailChangeRequests.userId, userId),
          lt(emailChangeRequests.expiresAt, now),
        ),
      )
    await tx
      .insert(emailChangeRequests)
      .values({ userId, newEmail, tokenHash, expiresAt })
      .onConflictDoUpdate({
        target: emailChangeRequests.userId,
        set: { newEmail, tokenHash, expiresAt },
      })
  })
}

// Deletes the request and returns it, in one statement: two uses racing on the same link cannot both
// win. Null for an unknown, used, replaced, cancelled or expired link.
export async function consumeEmailChangeRequest(
  tokenHash: string,
  now: Date,
  tx: DbTransaction,
): Promise<Pick<EmailChangeRequest, 'userId' | 'newEmail'> | null> {
  const [request] = await tx
    .delete(emailChangeRequests)
    .where(
      and(eq(emailChangeRequests.tokenHash, tokenHash), gt(emailChangeRequests.expiresAt, now)),
    )
    .returning({ userId: emailChangeRequests.userId, newEmail: emailChangeRequests.newEmail })
  return request ?? null
}

// Call it before writing to the account in the same transaction: a confirmation locks the request
// first, then the account, and the opposite order could deadlock.
export async function cancelEmailChangeRequest(userId: string, tx?: DbTransaction): Promise<void> {
  const client = tx ?? db
  await client.delete(emailChangeRequests).where(eq(emailChangeRequests.userId, userId))
}

// GDPR data minimisation: an address the user never confirmed is not kept past its link
export async function deleteExpiredEmailChangeRequests(now: Date): Promise<number> {
  const deleted = await db
    .delete(emailChangeRequests)
    .where(lt(emailChangeRequests.expiresAt, now))
    .returning({ userId: emailChangeRequests.userId })
  return deleted.length
}
