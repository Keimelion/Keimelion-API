import { pgEnum, pgTable, primaryKey, uniqueIndex, uuid, varchar } from 'drizzle-orm/pg-core'
import { EXTERNAL_PROVIDER_VALUES } from '@keimelion/sdk/enums'
import { timestamps } from '../../../shared/db/columns.js'
import { users } from '../users/users.schema.js'

export const externalProviderEnum = pgEnum('external_provider', EXTERNAL_PROVIDER_VALUES)

// The external accounts (Google…) that sign a user in. providerAccountId is the stable id the provider
// gives the account: its email can change.
export const externalAccounts = pgTable(
  'external_accounts',
  {
    provider: externalProviderEnum('provider').notNull(),
    providerAccountId: varchar('provider_account_id', { length: 255 }).notNull(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    ...timestamps(),
  },
  (table) => [
    primaryKey({ columns: [table.provider, table.providerAccountId] }),
    uniqueIndex('uniq_external_accounts_user_provider').on(table.userId, table.provider),
  ],
)

export type ExternalAccount = typeof externalAccounts.$inferSelect
