import { logger } from '../../shared/utils/logger.js'
import { computeTrendingScores } from './compute-trending-scores.js'

// Recomputes the trending scores now instead of waiting for the hourly run: `npm run trending:compute`.
try {
  const scoredItemsCount = await computeTrendingScores()
  logger.info({ scoredItemsCount }, 'Compute trending scores CLI completed')
  process.exit(0)
} catch (error) {
  logger.error({ error }, 'Compute trending scores CLI failed')
  process.exit(1)
}
