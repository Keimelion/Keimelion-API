import { isoDateSchema } from '@keimelion/sdk/schemas'
import { logger } from '../../shared/utils/logger.js'
import { toUtcIsoDate } from '../../shared/utils/time.js'
import { computeDailyStats, toPreviousUtcIsoDate } from './compute-daily-stats.js'

// Re-computes one UTC day that is over, yesterday by default: `npm run stats:compute -- 2026-12-01`.
// For an older day, active users only counts the users whose last activity is still on that day.
const pastIsoDateSchema = isoDateSchema.refine((date) => date < toUtcIsoDate(new Date()), {
  error: 'The day must be over: pass a date before today (UTC)',
})

const parsedDate = pastIsoDateSchema.safeParse(process.argv[2] ?? toPreviousUtcIsoDate(new Date()))
if (!parsedDate.success) {
  logger.error({ issues: parsedDate.error.issues }, 'Compute daily stats CLI: invalid date')
  process.exit(1)
}

try {
  await computeDailyStats(parsedDate.data)
  logger.info({ date: parsedDate.data }, 'Compute daily stats CLI completed')
  process.exit(0)
} catch (error) {
  logger.error({ error }, 'Compute daily stats CLI failed')
  process.exit(1)
}
