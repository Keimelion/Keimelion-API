import { and, desc, gte, lt } from 'drizzle-orm'
import { db } from '../../../db/client.js'
import { dailyStats } from '../../../db/entities/daily-stats/daily-stats.schema.js'
import type { DailyStatsRow } from './admin-stats.mapper.js'

export function findDailyStatsBetween(fromDate: string, toDate: string): Promise<DailyStatsRow[]> {
  return db
    .select({
      date: dailyStats.date,
      newUsers: dailyStats.newUsers,
      activeUsers: dailyStats.activeUsers,
      itemsCreated: dailyStats.itemsCreated,
      reservationsCreated: dailyStats.reservationsCreated,
      listsCreated: dailyStats.listsCreated,
      listItemsAdded: dailyStats.listItemsAdded,
      computedAt: dailyStats.computedAt,
    })
    .from(dailyStats)
    .where(and(gte(dailyStats.date, fromDate), lt(dailyStats.date, toDate)))
    .orderBy(desc(dailyStats.date))
}
