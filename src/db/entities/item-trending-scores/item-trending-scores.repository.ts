import { and, eq, gt, gte, isNotNull, or, sql } from 'drizzle-orm'
import type { SQL } from 'drizzle-orm'
import { QueryBuilder } from 'drizzle-orm/pg-core'
import type { AnyPgColumn, PgInsertSelectQueryBuilder } from 'drizzle-orm/pg-core'
import { db } from '../../client.js'
import { listItems } from '../list-items/list-items.schema.js'
import { reservations } from '../reservations/reservations.schema.js'
import { itemTrendingScores } from './item-trending-scores.schema.js'

const TRENDING_ACTIVITIES = [
  'reservations7d',
  'reservations30d',
  'listAdds7d',
  'listAdds30d',
] as const

type TrendingActivity = (typeof TRENDING_ACTIVITIES)[number]

export type TrendingWeights = Readonly<Record<TrendingActivity, number>>

export interface TrendingWindowStarts {
  start7d: Date
  start30d: Date
}

export interface TrendingScoreComputation {
  windowStarts: TrendingWindowStarts
  weights: TrendingWeights
  computedAt: Date
}

const subqueryBuilder = new QueryBuilder()

// Relational queries alias their tables: the correlation must use the column handed to `extras`.
export function trendingScoreExtras(item: { id: AnyPgColumn }): {
  trendingScore: SQL.Aliased<number>
} {
  return { trendingScore: trendingScoreOf(item.id).as('trending_score') }
}

export function trendingScoreOf(itemId: AnyPgColumn): SQL<number> {
  const storedScore = subqueryBuilder
    .select({ score: itemTrendingScores.score })
    .from(itemTrendingScores)
    .where(eq(itemTrendingScores.itemId, itemId))
  return sql<number>`coalesce(${storedScore}, 0)`
}

// Delete and insert in one transaction: readers keep seeing the previous scores until the commit.
export async function replaceItemTrendingScores(
  computation: TrendingScoreComputation,
): Promise<number> {
  return db.transaction(async (tx) => {
    await tx.delete(itemTrendingScores)
    const inserted = await tx
      .insert(itemTrendingScores)
      .select(selectTrendingScores(computation))
      .returning({ itemId: itemTrendingScores.itemId })
    return inserted.length
  })
}

// Starts from list_items: every reservation hangs off one, so a single pass sees both activities.
// A cancelled reservation or a removed list item is deleted, so it simply stops counting; a list
// that removed then re-added an item holds a single list_items row for it, counted once.
function selectTrendingScores({
  windowStarts,
  weights,
  computedAt,
}: TrendingScoreComputation): PgInsertSelectQueryBuilder<typeof itemTrendingScores> {
  const counts = countTrendingActivities(windowStarts)
  const score = weightedSum(counts, weights)
  const computedAtValue = sql<Date>`${computedAt.toISOString()}::timestamptz`
  return subqueryBuilder
    .select({
      itemId: listItems.itemId,
      score: score.as('score'),
      reservations7d: counts.reservations7d.as('reservations_7d'),
      reservations30d: counts.reservations30d.as('reservations_30d'),
      listAdds7d: counts.listAdds7d.as('list_adds_7d'),
      listAdds30d: counts.listAdds30d.as('list_adds_30d'),
      computedAt: computedAtValue.as('computed_at'),
      createdAt: computedAtValue.as('created_at'),
      updatedAt: computedAtValue.as('updated_at'),
    })
    .from(listItems)
    .leftJoin(reservations, isReservationOfListItemSince(windowStarts.start30d))
    .where(or(gte(listItems.createdAt, windowStarts.start30d), isNotNull(reservations.id)))
    .groupBy(listItems.itemId)
    .having(gt(score, 0))
}

function countTrendingActivities({
  start7d,
  start30d,
}: TrendingWindowStarts): Record<TrendingActivity, SQL<number>> {
  return {
    reservations7d: countWhere(reservations.id, gte(reservations.createdAt, start7d)),
    reservations30d: countWhere(reservations.id, gte(reservations.createdAt, start30d)),
    listAdds7d: countDistinctWhere(listItems.listId, gte(listItems.createdAt, start7d)),
    listAdds30d: countDistinctWhere(listItems.listId, gte(listItems.createdAt, start30d)),
  }
}

function weightedSum(
  counts: Record<TrendingActivity, SQL<number>>,
  weights: TrendingWeights,
): SQL<number> {
  const terms = TRENDING_ACTIVITIES.map(
    (activity) => sql`${weights[activity]}::integer * ${counts[activity]}`,
  )
  return sql<number>`(${sql.join(terms, sql` + `)})`
}

function isReservationOfListItemSince(windowStart: Date): SQL | undefined {
  return and(eq(reservations.listItemId, listItems.id), gte(reservations.createdAt, windowStart))
}

function countWhere(column: AnyPgColumn, condition: SQL): SQL<number> {
  return sql<number>`count(${column}) filter (where ${condition})::integer`
}

function countDistinctWhere(column: AnyPgColumn, condition: SQL): SQL<number> {
  return sql<number>`count(distinct ${column}) filter (where ${condition})::integer`
}
