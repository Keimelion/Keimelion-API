import { relations } from 'drizzle-orm'
import { externalAccounts } from './external-accounts.schema.js'
import { users } from '../users/users.schema.js'

export const externalAccountsRelations = relations(externalAccounts, ({ one }) => ({
  user: one(users, {
    fields: [externalAccounts.userId],
    references: [users.id],
  }),
}))
