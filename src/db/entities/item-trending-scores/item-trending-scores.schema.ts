import { index, integer, pgTable, timestamp, uuid } from 'drizzle-orm/pg-core'
import { timestamps } from '../../../shared/db/columns.js'
import { nonNegativeCheck, nonNegativeInt, positiveCheck } from '../../../shared/db/checks.js'
import { items } from '../items/items.schema.js'

// RGPD: a row holds aggregate counts of recent reservations and list adds of a catalog item, with no
// user id or any other identifier of a person, so it is not personal data and stays out of
// GET /users/me/export.
// Only items with recent activity get a row: a missing row reads as a score of 0.
export const itemTrendingScores = pgTable(
  'item_trending_scores',
  {
    itemId: uuid('item_id')
      .primaryKey()
      .references(() => items.id, { onDelete: 'cascade' }),
    score: integer('score').notNull(),
    reservations7d: nonNegativeInt('reservations_7d').notNull(),
    reservations30d: nonNegativeInt('reservations_30d').notNull(),
    listAdds7d: nonNegativeInt('list_adds_7d').notNull(),
    listAdds30d: nonNegativeInt('list_adds_30d').notNull(),
    computedAt: timestamp('computed_at', { withTimezone: true }).notNull(),
    ...timestamps(),
  },
  (table) => [
    index('item_trending_scores_score_idx').on(table.score.desc()),
    positiveCheck(table.score),
    nonNegativeCheck(table.reservations7d),
    nonNegativeCheck(table.reservations30d),
    nonNegativeCheck(table.listAdds7d),
    nonNegativeCheck(table.listAdds30d),
  ],
)
