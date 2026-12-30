import { pgEnum, pgTable, primaryKey, uniqueIndex, uuid, varchar } from 'drizzle-orm/pg-core'
import { OAUTH_PROVIDER_VALUES } from '@keimelion/sdk/enums'
import { timestamps } from '../../../shared/db/columns.js'
import { users } from '../users/users.schema.js'

export const oauthProviderEnum = pgEnum('oauth_provider', OAUTH_PROVIDER_VALUES)

// The external accounts (Google…) that sign a user in. providerAccountId is the stable id the provider
// gives the account: its email can change.
export const oauthAccounts = pgTable(
  'oauth_accounts',
  {
    provider: oauthProviderEnum('provider').notNull(),
    providerAccountId: varchar('provider_account_id', { length: 255 }).notNull(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    ...timestamps(),
  },
  (table) => [
    primaryKey({ columns: [table.provider, table.providerAccountId] }),
    uniqueIndex('uniq_oauth_accounts_user_provider').on(table.userId, table.provider),
  ],
)

export type OauthAccount = typeof oauthAccounts.$inferSelect
