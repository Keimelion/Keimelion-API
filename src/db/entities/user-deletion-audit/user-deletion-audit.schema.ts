import { pgEnum, pgTable, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core'
import { emailVarchar, timestamps, uuidPrimaryKey } from '../../../shared/db/columns.js'
import { nonEmptyCheck } from '../../../shared/db/checks.js'
import { DELETION_REASON_VALUES } from '@keimelion/sdk/enums'

export const deletionReasonEnum = pgEnum('deletion_reason', DELETION_REASON_VALUES)

// One row per deleted account: written by the deletion request, completed by the hard delete.
export const userDeletionAudit = pgTable(
  'user_deletion_audit',
  {
    id: uuidPrimaryKey(),
    userId: uuid('user_id').notNull(),
    email: emailVarchar('email').notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    hardDeletedAt: timestamp('hard_deleted_at', { withTimezone: true }),
    reason: deletionReasonEnum('reason').notNull(),
    ...timestamps(),
  },
  (table) => [
    uniqueIndex('user_deletion_audit_user_id_unique').on(table.userId),
    nonEmptyCheck(table.email),
  ],
)

export type UserDeletionAudit = typeof userDeletionAudit.$inferSelect
