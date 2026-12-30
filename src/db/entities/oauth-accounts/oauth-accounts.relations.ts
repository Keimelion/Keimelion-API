import { relations } from 'drizzle-orm'
import { oauthAccounts } from './oauth-accounts.schema.js'
import { users } from '../users/users.schema.js'

export const oauthAccountsRelations = relations(oauthAccounts, ({ one }) => ({
  user: one(users, {
    fields: [oauthAccounts.userId],
    references: [users.id],
  }),
}))
