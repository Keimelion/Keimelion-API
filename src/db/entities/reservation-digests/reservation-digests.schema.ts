import { index, pgTable, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core'
import { timestamps, uuidPrimaryKey } from '../../../shared/db/columns.js'
import { lists } from '../lists/lists.schema.js'
import { users } from '../users/users.schema.js'

// Last "a gift was reserved" digest sent to a list owner or editor, per list: the next digest
// counts the reservations created after it and is not sent before a day has passed.
export const reservationDigests = pgTable(
  'reservation_digests',
  {
    id: uuidPrimaryKey(),
    listId: uuid('list_id')
      .notNull()
      .references(() => lists.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    lastSentAt: timestamp('last_sent_at', { withTimezone: true }).notNull(),
    ...timestamps(),
  },
  (table) => [
    uniqueIndex('reservation_digests_list_id_user_id_unique').on(table.listId, table.userId),
    index('reservation_digests_user_id_idx').on(table.userId),
  ],
)

export type ReservationDigest = typeof reservationDigests.$inferSelect
