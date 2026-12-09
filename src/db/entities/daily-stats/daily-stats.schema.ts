import { date, pgTable, timestamp } from 'drizzle-orm/pg-core'
import { timestamps } from '../../../shared/db/columns.js'
import { nonNegativeCheck, nonNegativeInt } from '../../../shared/db/checks.js'

// RGPD: a row holds aggregate counts of one UTC day, with no user id or any other identifier of a
// person, so it is not personal data and stays out of GET /users/me/export.
// A snapshot, not a view: users and reservations get hard-deleted (inactive-user purge,
// cancellations), so counting from created_at later would rewrite past days.
export const dailyStats = pgTable(
  'daily_stats',
  {
    date: date('date', { mode: 'string' }).primaryKey(),
    newUsers: nonNegativeInt('new_users').notNull(),
    activeUsers: nonNegativeInt('active_users').notNull(),
    itemsCreated: nonNegativeInt('items_created').notNull(),
    reservationsCreated: nonNegativeInt('reservations_created').notNull(),
    listsCreated: nonNegativeInt('lists_created').notNull(),
    listItemsAdded: nonNegativeInt('list_items_added').notNull(),
    computedAt: timestamp('computed_at', { withTimezone: true }).notNull(),
    ...timestamps(),
  },
  (table) => [
    nonNegativeCheck(table.newUsers),
    nonNegativeCheck(table.activeUsers),
    nonNegativeCheck(table.itemsCreated),
    nonNegativeCheck(table.reservationsCreated),
    nonNegativeCheck(table.listsCreated),
    nonNegativeCheck(table.listItemsAdded),
  ],
)

export type DailyStats = typeof dailyStats.$inferSelect
