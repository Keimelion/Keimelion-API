import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

vi.mock('../../db/entities/daily-stats/daily-stats.repository.js', () => ({
  countDailyActivity: vi.fn(),
  hasDailyStatsForDate: vi.fn(),
  upsertDailyStats: vi.fn(),
}))

vi.mock('../../shared/utils/logger.js', () => ({
  logger: {
    info: vi.fn(),
    error: vi.fn(),
  },
}))

import {
  countDailyActivity,
  hasDailyStatsForDate,
  upsertDailyStats,
} from '../../db/entities/daily-stats/daily-stats.repository.js'
import { logger } from '../../shared/utils/logger.js'
import { ONE_HOUR_MS } from '../../shared/utils/time.js'
import {
  computeDailyStats,
  computeDailyStatsJob,
  toPreviousUtcIsoDate,
} from './compute-daily-stats.js'

const JUST_BEFORE_MIDNIGHT = new Date('2026-12-08T23:55:00.000Z')
const FIRST_RUN_AT = new Date('2026-12-09T00:10:00.000Z')
const RESTARTED_AT = new Date('2026-12-09T05:30:00.000Z')
const FIRST_RUN_AFTER_RESTART_AT = new Date('2026-12-09T06:10:00.000Z')
const COUNTS = {
  newUsers: 12,
  itemsCreated: 30,
  reservationsCreated: 7,
  listsCreated: 5,
  listItemsAdded: 41,
}

describe('compute-daily-stats cron job', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(JUST_BEFORE_MIDNIGHT)
    vi.clearAllMocks()
  })

  afterEach(() => {
    computeDailyStatsJob.stop()
    vi.useRealTimers()
  })

  it('does not run at startup', () => {
    computeDailyStatsJob.start()

    expect(hasDailyStatsForDate).not.toHaveBeenCalled()
  })

  it('stores the previous UTC day counted over [day 00:00, next day 00:00) on the first run after midnight, at 00:10 UTC', async () => {
    vi.mocked(hasDailyStatsForDate).mockResolvedValueOnce(false)
    vi.mocked(countDailyActivity).mockResolvedValueOnce(COUNTS)

    computeDailyStatsJob.start()
    await vi.advanceTimersByTimeAsync(ONE_HOUR_MS)

    expect(hasDailyStatsForDate).toHaveBeenCalledExactlyOnceWith('2026-12-08')
    expect(countDailyActivity).toHaveBeenCalledExactlyOnceWith({
      start: new Date('2026-12-08T00:00:00.000Z'),
      end: new Date('2026-12-09T00:00:00.000Z'),
    })
    expect(upsertDailyStats).toHaveBeenCalledExactlyOnceWith('2026-12-08', COUNTS, FIRST_RUN_AT)
    expect(logger.info).toHaveBeenCalledWith({ processedCount: 1 }, 'Compute daily stats completed')
  })

  it('catches up the previous day on the first hourly run after a restart that missed 00:10 UTC', async () => {
    vi.setSystemTime(RESTARTED_AT)
    vi.mocked(hasDailyStatsForDate).mockResolvedValueOnce(false)
    vi.mocked(countDailyActivity).mockResolvedValueOnce(COUNTS)

    computeDailyStatsJob.start()
    await vi.advanceTimersByTimeAsync(ONE_HOUR_MS)

    expect(upsertDailyStats).toHaveBeenCalledExactlyOnceWith(
      '2026-12-08',
      COUNTS,
      FIRST_RUN_AFTER_RESTART_AT,
    )
  })

  it('leaves a day already stored untouched on the next runs', async () => {
    vi.mocked(hasDailyStatsForDate).mockResolvedValue(true)

    computeDailyStatsJob.start()
    await vi.advanceTimersByTimeAsync(ONE_HOUR_MS * 3)

    expect(hasDailyStatsForDate).toHaveBeenCalledTimes(3)
    expect(countDailyActivity).not.toHaveBeenCalled()
    expect(upsertDailyStats).not.toHaveBeenCalled()
    expect(logger.info).toHaveBeenCalledWith({ processedCount: 0 }, 'Compute daily stats completed')
  })

  it('logs the error, stores nothing and retries on the next run when counting fails', async () => {
    const error = new Error('DB failure')
    vi.mocked(hasDailyStatsForDate).mockResolvedValue(false)
    vi.mocked(countDailyActivity).mockRejectedValueOnce(error)
    vi.mocked(countDailyActivity).mockResolvedValueOnce(COUNTS)

    computeDailyStatsJob.start()
    await vi.advanceTimersByTimeAsync(ONE_HOUR_MS)

    expect(logger.error).toHaveBeenCalledWith({ error }, 'Compute daily stats failed')
    expect(upsertDailyStats).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(ONE_HOUR_MS)

    expect(upsertDailyStats).toHaveBeenCalledOnce()
  })

  it('stop cancels scheduled runs', async () => {
    computeDailyStatsJob.start()
    computeDailyStatsJob.stop()
    await vi.advanceTimersByTimeAsync(ONE_HOUR_MS * 3)

    expect(hasDailyStatsForDate).not.toHaveBeenCalled()
  })
})

describe('computeDailyStats', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(FIRST_RUN_AT)
    vi.clearAllMocks()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('upserts the same day key on every re-run, so a re-run overwrites instead of duplicating', async () => {
    const recounted = { ...COUNTS, itemsCreated: 31 }
    vi.mocked(countDailyActivity).mockResolvedValueOnce(COUNTS).mockResolvedValueOnce(recounted)

    await computeDailyStats('2026-12-08')
    await computeDailyStats('2026-12-08')

    expect(vi.mocked(upsertDailyStats).mock.calls).toEqual([
      ['2026-12-08', COUNTS, FIRST_RUN_AT],
      ['2026-12-08', recounted, FIRST_RUN_AT],
    ])
  })

  it('counts a day across a month and year boundary', async () => {
    vi.mocked(countDailyActivity).mockResolvedValueOnce(COUNTS)

    await computeDailyStats('2026-12-31')

    expect(countDailyActivity).toHaveBeenCalledWith({
      start: new Date('2026-12-31T00:00:00.000Z'),
      end: new Date('2027-01-01T00:00:00.000Z'),
    })
  })
})

describe('toPreviousUtcIsoDate', () => {
  it.each([
    ['2026-12-09T00:00:00.000Z', '2026-12-08'],
    ['2026-12-09T23:59:59.999Z', '2026-12-08'],
    ['2027-01-01T00:05:00.000Z', '2026-12-31'],
    ['2028-03-01T00:05:00.000Z', '2028-02-29'],
  ])('at %s is %s', (now, expected) => {
    expect(toPreviousUtcIsoDate(new Date(now))).toBe(expected)
  })
})
