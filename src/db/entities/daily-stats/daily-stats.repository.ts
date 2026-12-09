import { and, count, eq, gte, lt } from 'drizzle-orm'
import type { AnyPgColumn, PgTable } from 'drizzle-orm/pg-core'
import { db } from '../../client.js'
import { items } from '../items/items.schema.js'
import { listItems } from '../list-items/list-items.schema.js'
import { lists } from '../lists/lists.schema.js'
import { reservations } from '../reservations/reservations.schema.js'
import { users } from '../users/users.schema.js'
import { dailyStats } from './daily-stats.schema.js'

export interface UtcDayWindow {
  start: Date
  end: Date
}

export interface DailyActivityCounts {
  newUsers: number
  activeUsers: number
  itemsCreated: number
  reservationsCreated: number
  listsCreated: number
  listItemsAdded: number
}

// Soft-deleted users and lists are counted on purpose: they were still created that day.
export async function countDailyActivity(window: UtcDayWindow): Promise<DailyActivityCounts> {
  const [newUsers, activeUsers, itemsCreated, reservationsCreated, listsCreated, listItemsAdded] =
    await Promise.all([
      countRowsWithin(users, users.createdAt, window),
      countRowsWithin(users, users.lastActiveAt, window),
      countRowsWithin(items, items.createdAt, window),
      countRowsWithin(reservations, reservations.createdAt, window),
      countRowsWithin(lists, lists.createdAt, window),
      countRowsWithin(listItems, listItems.createdAt, window),
    ])
  return { newUsers, activeUsers, itemsCreated, reservationsCreated, listsCreated, listItemsAdded }
}

export async function hasDailyStatsForDate(date: string): Promise<boolean> {
  const rows = await db
    .select({ date: dailyStats.date })
    .from(dailyStats)
    .where(eq(dailyStats.date, date))
    .limit(1)
  return rows.length > 0
}

// Re-computing a day overwrites its row: one row per day, whatever the number of runs.
export async function upsertDailyStats(
  date: string,
  counts: DailyActivityCounts,
  computedAt: Date,
): Promise<void> {
  const fields = { ...counts, computedAt, updatedAt: computedAt }
  await db
    .insert(dailyStats)
    .values({ date, ...fields })
    .onConflictDoUpdate({ target: dailyStats.date, set: fields })
}

async function countRowsWithin(
  table: PgTable,
  column: AnyPgColumn,
  window: UtcDayWindow,
): Promise<number> {
  const [row] = await db
    .select({ count: count() })
    .from(table)
    .where(and(gte(column, window.start), lt(column, window.end)))
  return row?.count ?? 0
}
