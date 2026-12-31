import type { db as Db } from '../../client.js'
import type { ExternalProvider } from '@keimelion/sdk/enums'
import { externalAccounts } from './external-accounts.schema.js'

interface ExternalAccountFixture {
  userEmail: string
  provider: ExternalProvider
  providerAccountId: string
}

const EXTERNAL_ACCOUNT_FIXTURES: readonly ExternalAccountFixture[] = [
  {
    userEmail: 'google.user@gmail.com',
    provider: 'google',
    providerAccountId: '100000000000000000001',
  },
]

export async function seedExternalAccounts(db: typeof Db): Promise<void> {
  const userRows = await db.query.users.findMany({ columns: { id: true, email: true } })
  const userIdByEmail = new Map(userRows.map((row) => [row.email, row.id]))

  const values = EXTERNAL_ACCOUNT_FIXTURES.flatMap(({ userEmail, ...account }) => {
    const userId = userIdByEmail.get(userEmail)
    return userId === undefined ? [] : [{ userId, ...account }]
  })

  const inserted = await db
    .insert(externalAccounts)
    .values(values)
    .onConflictDoNothing()
    .returning({ userId: externalAccounts.userId })
  console.log(`  external_accounts  ${String(inserted.length)} rows`)
}
