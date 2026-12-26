import { index, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core'
import { emailVarchar, timestamps } from '../../../shared/db/columns.js'
import { users } from '../users/users.schema.js'

// An email address waiting for its owner to open the link sent to it: one per account, deleted once
// confirmed, cancelled or expired. Only the SHA-256 of the token is stored. newEmail is lowercase.
export const emailChangeRequests = pgTable(
  'email_change_requests',
  {
    userId: uuid('user_id')
      .primaryKey()
      .references(() => users.id, { onDelete: 'cascade' }),
    newEmail: emailVarchar('new_email').notNull().unique(),
    tokenHash: text('token_hash').notNull().unique(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    ...timestamps(),
  },
  (table) => [index('email_change_requests_expires_at_idx').on(table.expiresAt)],
)

export type EmailChangeRequest = typeof emailChangeRequests.$inferSelect
