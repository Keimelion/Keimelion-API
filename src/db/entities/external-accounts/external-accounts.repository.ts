import { and, eq } from 'drizzle-orm'
import { db } from '../../client.js'
import type { DbTransaction } from '../../client.js'
import type { UserRowWithAvatar } from '../../../shared/types/user.js'
import { externalAccounts } from './external-accounts.schema.js'
import type { ExternalAccount } from './external-accounts.schema.js'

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

export async function deleteUserExternalAccounts(userId: string, tx: DbTransaction): Promise<void> {
  await tx.delete(externalAccounts).where(eq(externalAccounts.userId, userId))
}
