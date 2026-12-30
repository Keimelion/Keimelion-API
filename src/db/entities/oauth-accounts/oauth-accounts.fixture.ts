import type { db as Db } from '../../client.js'
import type { OauthProvider } from '@keimelion/sdk/enums'
import { oauthAccounts } from './oauth-accounts.schema.js'

interface OauthAccountFixture {
  userEmail: string
  provider: OauthProvider
  providerAccountId: string
}

const OAUTH_ACCOUNT_FIXTURES: readonly OauthAccountFixture[] = [
  {
    userEmail: 'google.user@gmail.com',
    provider: 'google',
    providerAccountId: '100000000000000000001',
  },
]

export async function seedOauthAccounts(db: typeof Db): Promise<void> {
  const userRows = await db.query.users.findMany({ columns: { id: true, email: true } })
  const userIdByEmail = new Map(userRows.map((row) => [row.email, row.id]))

  const values = OAUTH_ACCOUNT_FIXTURES.flatMap(({ userEmail, ...account }) => {
    const userId = userIdByEmail.get(userEmail)
    return userId === undefined ? [] : [{ userId, ...account }]
  })

  const inserted = await db
    .insert(oauthAccounts)
    .values(values)
    .onConflictDoNothing()
    .returning({ userId: oauthAccounts.userId })
  console.log(`  oauth_accounts  ${String(inserted.length)} rows`)
}
