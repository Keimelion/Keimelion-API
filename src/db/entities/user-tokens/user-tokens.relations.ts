import { relations } from 'drizzle-orm'
import { userTokens } from './user-tokens.schema.js'
import { users } from '../users/users.schema.js'

export const userTokensRelations = relations(userTokens, ({ one }) => ({
  user: one(users, {
    fields: [userTokens.userId],
    references: [users.id],
  }),
}))
