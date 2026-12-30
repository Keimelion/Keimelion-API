import { and, eq } from 'drizzle-orm'
import { db } from '../../client.js'
import type { DbTransaction } from '../../client.js'
import type { UserRowWithAvatar } from '../../../shared/types/user.js'
import { oauthAccounts } from './oauth-accounts.schema.js'
import type { OauthAccount } from './oauth-accounts.schema.js'

export async function findUserByOauthAccount({
  provider,
  providerAccountId,
}: Pick<OauthAccount, 'provider' | 'providerAccountId'>): Promise<UserRowWithAvatar | null> {
  const account = await db.query.oauthAccounts.findFirst({
    where: and(
      eq(oauthAccounts.provider, provider),
      eq(oauthAccounts.providerAccountId, providerAccountId),
    ),
    with: { user: { with: { avatarImage: true } } },
  })
  return account?.user ?? null
}

export async function deleteUserOauthAccounts(userId: string, tx: DbTransaction): Promise<void> {
  await tx.delete(oauthAccounts).where(eq(oauthAccounts.userId, userId))
}
