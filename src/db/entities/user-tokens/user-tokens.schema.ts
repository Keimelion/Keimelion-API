import { index, pgEnum, pgTable, primaryKey, text, timestamp, uuid } from 'drizzle-orm/pg-core'
import { timestamps } from '../../../shared/db/columns.js'
import { USER_TOKEN_TYPE_VALUES } from '../../../shared/enums/user-token-type.js'
import { users } from '../users/users.schema.js'

export const userTokenTypeEnum = pgEnum('user_token_type', USER_TOKEN_TYPE_VALUES)

// Links sent by email to an account, one per type: a new link replaces the previous one. An invitation
// is a password_reset link. Only the SHA-256 of the token is stored.
// RGPD: technical secrets, left out of the personal data export like the session tokens.
export const userTokens = pgTable(
  'user_tokens',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    type: userTokenTypeEnum('type').notNull(),
    tokenHash: text('token_hash').notNull().unique(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    ...timestamps(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.type] }),
    index('user_tokens_expires_at_idx').on(table.expiresAt),
  ],
)

export type UserToken = typeof userTokens.$inferSelect
