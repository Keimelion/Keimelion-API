import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

vi.mock('../../db/entities/access-tokens/access-tokens.repository.js', () => ({
  deleteExpiredAccessTokens: vi.fn(),
}))

vi.mock('../../shared/utils/logger.js', () => ({
  logger: {
    info: vi.fn(),
    error: vi.fn(),
  },
}))

import { deleteExpiredAccessTokens } from '../../db/entities/access-tokens/access-tokens.repository.js'
import { logger } from '../../shared/utils/logger.js'
import { ONE_HOUR_MS, ONE_SECOND_MS } from '../../shared/utils/time.js'
import { cleanupExpiredAccessTokens } from './cleanup-expired-access-tokens.js'

const START = new Date('2026-12-09T00:00:00.000Z')
const FIRST_RUN_AT = new Date('2026-12-09T00:05:00.000Z')

describe('cleanup-expired-access-tokens cron job', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(START)
    vi.clearAllMocks()
  })

  afterEach(() => {
    cleanupExpiredAccessTokens.stop()
    vi.useRealTimers()
  })

  it('runs hourly at :05 UTC, not at startup', async () => {
    vi.mocked(deleteExpiredAccessTokens).mockResolvedValue(0)

    cleanupExpiredAccessTokens.start()
    await vi.advanceTimersByTimeAsync(FIRST_RUN_AT.getTime() - START.getTime() - ONE_SECOND_MS)

    expect(vi.mocked(deleteExpiredAccessTokens)).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(ONE_SECOND_MS)
    expect(vi.mocked(deleteExpiredAccessTokens)).toHaveBeenCalledOnce()

    await vi.advanceTimersByTimeAsync(ONE_HOUR_MS)
    expect(vi.mocked(deleteExpiredAccessTokens)).toHaveBeenCalledTimes(2)
  })

  it('logs the number of deleted rows after each run', async () => {
    vi.mocked(deleteExpiredAccessTokens).mockResolvedValueOnce(5)

    cleanupExpiredAccessTokens.start()
    await vi.advanceTimersByTimeAsync(ONE_HOUR_MS)

    expect(vi.mocked(logger.info)).toHaveBeenCalledWith(
      { processedCount: 5 },
      'Expired JWT cleanup completed',
    )
  })

  it('logs zero deleted rows when no tokens are expired', async () => {
    vi.mocked(deleteExpiredAccessTokens).mockResolvedValueOnce(0)

    cleanupExpiredAccessTokens.start()
    await vi.advanceTimersByTimeAsync(ONE_HOUR_MS)

    expect(vi.mocked(logger.info)).toHaveBeenCalledWith(
      { processedCount: 0 },
      'Expired JWT cleanup completed',
    )
  })

  it('logs the error and continues when deleteExpiredAccessTokens throws', async () => {
    const error = new Error('DB failure')
    vi.mocked(deleteExpiredAccessTokens).mockRejectedValueOnce(error)
    vi.mocked(deleteExpiredAccessTokens).mockResolvedValueOnce(2)

    cleanupExpiredAccessTokens.start()
    await vi.advanceTimersByTimeAsync(ONE_HOUR_MS)

    expect(vi.mocked(logger.error)).toHaveBeenCalledWith({ error }, 'Expired JWT cleanup failed')
    expect(vi.mocked(logger.info)).not.toHaveBeenCalledWith(
      expect.anything(),
      'Expired JWT cleanup completed',
    )

    await vi.advanceTimersByTimeAsync(ONE_HOUR_MS)

    expect(vi.mocked(deleteExpiredAccessTokens)).toHaveBeenCalledTimes(2)
    expect(vi.mocked(logger.info)).toHaveBeenCalledWith(
      { processedCount: 2 },
      'Expired JWT cleanup completed',
    )
  })

  it('overlap guard prevents concurrent runs', async () => {
    let resolveFirst!: (value: number) => void
    const firstRunPromise = new Promise<number>((resolve) => {
      resolveFirst = resolve
    })
    vi.mocked(deleteExpiredAccessTokens).mockReturnValueOnce(firstRunPromise)

    cleanupExpiredAccessTokens.start()
    await vi.advanceTimersByTimeAsync(ONE_HOUR_MS)

    await vi.advanceTimersByTimeAsync(ONE_HOUR_MS)

    expect(vi.mocked(deleteExpiredAccessTokens)).toHaveBeenCalledOnce()

    resolveFirst(1)
    await vi.advanceTimersByTimeAsync(0)

    await vi.advanceTimersByTimeAsync(ONE_HOUR_MS)
    expect(vi.mocked(deleteExpiredAccessTokens)).toHaveBeenCalledTimes(2)
  })

  it('stop cancels scheduled runs', async () => {
    vi.mocked(deleteExpiredAccessTokens).mockResolvedValue(0)

    cleanupExpiredAccessTokens.start()
    cleanupExpiredAccessTokens.stop()
    await vi.advanceTimersByTimeAsync(ONE_HOUR_MS * 3)

    expect(vi.mocked(deleteExpiredAccessTokens)).not.toHaveBeenCalled()
  })
})
