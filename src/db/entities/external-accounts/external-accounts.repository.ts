import { and, eq } from 'drizzle-orm'
import type { ExternalProvider } from '@keimelion/sdk/enums'
import { db } from '../../client.js'
import type { DbTransaction } from '../../client.js'
import type { UserRowWithAvatar } from '../../../shared/types/user.js'
import { externalAccounts } from './external-accounts.schema.js'
import type { ExternalAccount } from './external-accounts.schema.js'

type NewExternalAccount = Pick<ExternalAccount, 'userId' | 'provider' | 'providerAccountId'>

export async function findUserByExternalAccount({
  provider,
  providerAccountId,
}: Pick<ExternalAccount, 'provider' | 'providerAccountId'>): Promise<UserRowWithAvatar | null> {
  const account = await db.query.externalAccounts.findFirst({
    where: and(
      eq(externalAccounts.provider, provider),
      eq(externalAccounts.providerAccountId, providerAccountId),
    ),
    with: { user: { with: { avatarImage: true } } },
  })
  return account?.user ?? null
}

export async function findLinkedProviders(userId: string): Promise<ExternalProvider[]> {
  const accounts = await db.query.externalAccounts.findMany({
    columns: { provider: true },
    where: eq(externalAccounts.userId, userId),
    orderBy: externalAccounts.provider,
  })
  return accounts.map(({ provider }) => provider)
}

export async function hasExternalAccount(
  userId: string,
  provider: ExternalProvider,
  tx: DbTransaction,
): Promise<boolean> {
  const account = await tx.query.externalAccounts.findFirst({
    columns: { userId: true },
    where: and(eq(externalAccounts.userId, userId), eq(externalAccounts.provider, provider)),
  })
  return account !== undefined
}

// Resolves false when the external account is already linked, or the user already has one of this
// provider: the two unique constraints decide, so simultaneous requests cannot link twice.
export async function insertExternalAccount(
  { userId, provider, providerAccountId }: NewExternalAccount,
  tx?: DbTransaction,
): Promise<boolean> {
  const inserted = await (tx ?? db)
    .insert(externalAccounts)
    .values({ userId, provider, providerAccountId })
    .onConflictDoNothing()
    .returning({ userId: externalAccounts.userId })
  return inserted.length > 0
}

export async function deleteExternalAccount(
  userId: string,
  provider: ExternalProvider,
  tx: DbTransaction,
): Promise<boolean> {
  const deleted = await tx
    .delete(externalAccounts)
    .where(and(eq(externalAccounts.userId, userId), eq(externalAccounts.provider, provider)))
    .returning({ userId: externalAccounts.userId })
  return deleted.length > 0
}

export async function deleteUserExternalAccounts(userId: string, tx: DbTransaction): Promise<void> {
  await tx.delete(externalAccounts).where(eq(externalAccounts.userId, userId))
}
