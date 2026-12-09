import {
  countDailyActivity,
  hasDailyStatsForDate,
  upsertDailyStats,
} from '../../db/entities/daily-stats/daily-stats.repository.js'
import type { UtcDayWindow } from '../../db/entities/daily-stats/daily-stats.repository.js'
import { ONE_DAY_MS, ONE_MINUTE_MS, subtractDays, toUtcIsoDate } from '../../shared/utils/time.js'
import { createCronJob } from '../create-cron-job.js'

// The cron runner only knows intervals, not a time of day: the job polls, the first tick after
// midnight UTC stores the day that just ended and the next ticks of the day find its row and skip.
// Polling also catches up a day missed while the server was down at midnight.
const COMPUTE_DAILY_STATS_INTERVAL_MS = 10 * ONE_MINUTE_MS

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
  intervalMs: COMPUTE_DAILY_STATS_INTERVAL_MS,
  run: computePreviousDayStatsOnce,
})
