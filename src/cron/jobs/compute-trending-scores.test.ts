import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

vi.mock('../../db/entities/item-trending-scores/item-trending-scores.repository.js', () => ({
  replaceItemTrendingScores: vi.fn(),
}))

vi.mock('../../shared/utils/logger.js', () => ({
  logger: {
    info: vi.fn(),
    error: vi.fn(),
  },
}))

import { replaceItemTrendingScores } from '../../db/entities/item-trending-scores/item-trending-scores.repository.js'
import { logger } from '../../shared/utils/logger.js'
import { ONE_HOUR_MS } from '../../shared/utils/time.js'
import { computeTrendingScores, computeTrendingScoresJob } from './compute-trending-scores.js'

const STARTED_AT = new Date('2026-12-09T10:00:00.000Z')
const FIRST_RUN_AT = new Date('2026-12-09T10:55:00.000Z')
const SPEC_WEIGHTS = { reservations7d: 3, reservations30d: 1, listAdds7d: 2, listAdds30d: 1 }

describe('compute-trending-scores cron job', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(STARTED_AT)
    vi.clearAllMocks()
  })

  afterEach(() => {
    computeTrendingScoresJob.stop()
    vi.useRealTimers()
  })

  it('does not run at startup', () => {
    computeTrendingScoresJob.start()

    expect(replaceItemTrendingScores).not.toHaveBeenCalled()
  })

  it('recomputes every score hourly at :55 UTC and logs how many items got one', async () => {
    vi.mocked(replaceItemTrendingScores).mockResolvedValue(42)

    computeTrendingScoresJob.start()
    await vi.advanceTimersByTimeAsync(ONE_HOUR_MS)

    expect(replaceItemTrendingScores).toHaveBeenCalledExactlyOnceWith({
      windowStarts: {
        start7d: new Date('2026-12-02T10:55:00.000Z'),
        start30d: new Date('2026-11-09T10:55:00.000Z'),
      },
      weights: SPEC_WEIGHTS,
      computedAt: FIRST_RUN_AT,
    })
    expect(logger.info).toHaveBeenCalledWith(
      { processedCount: 42 },
      'Compute trending scores completed',
    )

    await vi.advanceTimersByTimeAsync(ONE_HOUR_MS)

    expect(replaceItemTrendingScores).toHaveBeenCalledTimes(2)
  })

  it('logs the error and retries on the next run when the recompute fails', async () => {
    const error = new Error('DB failure')
    vi.mocked(replaceItemTrendingScores).mockRejectedValueOnce(error).mockResolvedValueOnce(3)

    computeTrendingScoresJob.start()
    await vi.advanceTimersByTimeAsync(ONE_HOUR_MS)

    expect(logger.error).toHaveBeenCalledWith({ error }, 'Compute trending scores failed')

    await vi.advanceTimersByTimeAsync(ONE_HOUR_MS)

    expect(logger.info).toHaveBeenCalledWith(
      { processedCount: 3 },
      'Compute trending scores completed',
    )
  })

  it('stop cancels scheduled runs', async () => {
    computeTrendingScoresJob.start()
    computeTrendingScoresJob.stop()
    await vi.advanceTimersByTimeAsync(ONE_HOUR_MS * 3)

    expect(replaceItemTrendingScores).not.toHaveBeenCalled()
  })
})

describe('computeTrendingScores', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.clearAllMocks()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('opens the 7-day and 30-day windows exactly 7 × 24 h and 30 × 24 h before now', async () => {
    vi.setSystemTime(new Date('2027-03-01T00:30:00.000Z'))
    vi.mocked(replaceItemTrendingScores).mockResolvedValueOnce(0)

    await computeTrendingScores()

    expect(vi.mocked(replaceItemTrendingScores).mock.calls[0]?.[0].windowStarts).toEqual({
      start7d: new Date('2027-02-22T00:30:00.000Z'),
      start30d: new Date('2027-01-30T00:30:00.000Z'),
    })
  })

  it('recomputes from scratch on every run with the same inputs, so a re-run is idempotent', async () => {
    vi.setSystemTime(FIRST_RUN_AT)
    vi.mocked(replaceItemTrendingScores).mockResolvedValue(5)

    await expect(computeTrendingScores()).resolves.toBe(5)
    await expect(computeTrendingScores()).resolves.toBe(5)

    const [firstRun, secondRun] = vi.mocked(replaceItemTrendingScores).mock.calls
    expect(secondRun).toEqual(firstRun)
  })
})
