import { replaceItemTrendingScores } from '../../db/entities/item-trending-scores/item-trending-scores.repository.js'
import type { TrendingWeights } from '../../db/entities/item-trending-scores/item-trending-scores.repository.js'
import { subtractDays } from '../../shared/utils/time.js'
import { createCronJob } from '../create-cron-job.js'

const COMPUTE_TRENDING_SCORES_SCHEDULE = '55 * * * *'

const TRENDING_SHORT_WINDOW_DAYS = 7
const TRENDING_LONG_WINDOW_DAYS = 30

// The 30-day counts include the last 7 days, so recent activity weighs in both terms.
const TRENDING_WEIGHTS: TrendingWeights = {
  reservations7d: 3,
  reservations30d: 1,
  listAdds7d: 2,
  listAdds30d: 1,
}

export async function computeTrendingScores(): Promise<number> {
  const computedAt = new Date()
  return replaceItemTrendingScores({
    windowStarts: {
      start7d: subtractDays(computedAt, TRENDING_SHORT_WINDOW_DAYS),
      start30d: subtractDays(computedAt, TRENDING_LONG_WINDOW_DAYS),
    },
    weights: TRENDING_WEIGHTS,
    computedAt,
  })
}

export const computeTrendingScoresJob = createCronJob({
  name: 'Compute trending scores',
  schedule: COMPUTE_TRENDING_SCORES_SCHEDULE,
  run: computeTrendingScores,
})
