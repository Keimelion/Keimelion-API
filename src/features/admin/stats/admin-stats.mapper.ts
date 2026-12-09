import type { AdminDailyStatsParsed } from '@keimelion/sdk/schemas'
import type { DailyStats } from '../../../db/entities/daily-stats/daily-stats.schema.js'

export type AdminDailyStats = AdminDailyStatsParsed

export type DailyStatsRow = Omit<DailyStats, 'createdAt' | 'updatedAt'>

export function toAdminDailyStats(row: DailyStatsRow): AdminDailyStats {
  return {
    date: row.date,
    newUsers: row.newUsers,
    activeUsers: row.activeUsers,
    itemsCreated: row.itemsCreated,
    reservationsCreated: row.reservationsCreated,
    listsCreated: row.listsCreated,
    listItemsAdded: row.listItemsAdded,
    computedAt: row.computedAt,
  }
}
