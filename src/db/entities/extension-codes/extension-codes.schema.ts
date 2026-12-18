import { index, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core'
import { sql } from 'drizzle-orm'
import { timestamps } from '../../../shared/db/columns.js'
import { users } from '../users/users.schema.js'

// Single-use codes the web app hands to the browser extension, which trades one for a session of
// its own. Only the SHA-256 of a code is stored; usedAt marks it spent.
export const extensionCodes = pgTable(
  'extension_codes',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    codeHash: text('code_hash').notNull().unique(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    usedAt: timestamp('used_at', { withTimezone: true }),
    ...timestamps(),
  },
  (table) => [
    index('extension_codes_user_id_idx').on(table.userId),
    index('extension_codes_expires_at_idx').on(table.expiresAt),
  ],
)

export type ExtensionCode = typeof extensionCodes.$inferSelect
