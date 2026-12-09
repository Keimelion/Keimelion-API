import {
  countDailyActivity,
  hasDailyStatsForDate,
  upsertDailyStats,
} from '../../db/entities/daily-stats/daily-stats.repository.js'
import type { UtcDayWindow } from '../../db/entities/daily-stats/daily-stats.repository.js'
import { ONE_DAY_MS, subtractDays, toUtcIsoDate } from '../../shared/utils/time.js'
import { createCronJob } from '../create-cron-job.js'

// Hourly rather than once at 00:10 UTC: the first run after midnight UTC stores the day that just
// ended and the next runs of the day find its row and skip, so a run missed while the server was
// down is caught up within the hour after it restarts.
const COMPUTE_DAILY_STATS_SCHEDULE = '10 * * * *'

export async function computeDailyStats(date: string): Promise<void> {
  const computedAt = new Date()
  const counts = await countDailyActivity(buildUtcDayWindow(date))
  await upsertDailyStats(date, counts, computedAt)
}

export function toPreviousUtcIsoDate(now: Date): string {
  return toUtcIsoDate(subtractDays(now, 1))
}

async function computePreviousDayStatsOnce(): Promise<number> {
  const previousDay = toPreviousUtcIsoDate(new Date())
  if (await hasDailyStatsForDate(previousDay)) return 0

  await computeDailyStats(previousDay)
  return 1
}

function buildUtcDayWindow(date: string): UtcDayWindow {
  const start = new Date(`${date}T00:00:00.000Z`)
  return { start, end: new Date(start.getTime() + ONE_DAY_MS) }
}

export const computeDailyStatsJob = createCronJob({
  name: 'Compute daily stats',
  schedule: COMPUTE_DAILY_STATS_SCHEDULE,
  run: computePreviousDayStatsOnce,
})
