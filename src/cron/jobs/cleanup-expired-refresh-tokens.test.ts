import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

vi.mock('../../db/entities/refresh-tokens/refresh-tokens.repository.js', () => ({
  deleteExpiredRefreshTokens: vi.fn(),
}))

vi.mock('../../shared/utils/logger.js', () => ({
  logger: {
    info: vi.fn(),
    error: vi.fn(),
  },
}))

import { deleteExpiredRefreshTokens } from '../../db/entities/refresh-tokens/refresh-tokens.repository.js'
import { logger } from '../../shared/utils/logger.js'
import { ONE_HOUR_MS, ONE_SECOND_MS } from '../../shared/utils/time.js'
import { cleanupExpiredRefreshTokens } from './cleanup-expired-refresh-tokens.js'

const START = new Date('2026-12-09T00:00:00.000Z')
const FIRST_RUN_AT = new Date('2026-12-09T00:20:00.000Z')

describe('cleanup-expired-refresh-tokens cron job', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(START)
    vi.clearAllMocks()
  })

  afterEach(() => {
    cleanupExpiredRefreshTokens.stop()
    vi.useRealTimers()
  })

  it('runs hourly at :20 UTC, not at startup', async () => {
    vi.mocked(deleteExpiredRefreshTokens).mockResolvedValue(0)

    cleanupExpiredRefreshTokens.start()
    await vi.advanceTimersByTimeAsync(FIRST_RUN_AT.getTime() - START.getTime() - ONE_SECOND_MS)

    expect(vi.mocked(deleteExpiredRefreshTokens)).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(ONE_SECOND_MS)
    expect(vi.mocked(deleteExpiredRefreshTokens)).toHaveBeenCalledOnce()

    await vi.advanceTimersByTimeAsync(ONE_HOUR_MS)
    expect(vi.mocked(deleteExpiredRefreshTokens)).toHaveBeenCalledTimes(2)
  })

  it('logs the number of deleted rows after each run', async () => {
    vi.mocked(deleteExpiredRefreshTokens).mockResolvedValueOnce(5)

    cleanupExpiredRefreshTokens.start()
    await vi.advanceTimersByTimeAsync(ONE_HOUR_MS)

    expect(vi.mocked(logger.info)).toHaveBeenCalledWith(
      { processedCount: 5 },
      'Expired refresh token cleanup completed',
    )
  })

  it('logs zero deleted rows when no tokens are expired', async () => {
    vi.mocked(deleteExpiredRefreshTokens).mockResolvedValueOnce(0)

    cleanupExpiredRefreshTokens.start()
    await vi.advanceTimersByTimeAsync(ONE_HOUR_MS)

    expect(vi.mocked(logger.info)).toHaveBeenCalledWith(
      { processedCount: 0 },
      'Expired refresh token cleanup completed',
    )
  })

  it('logs the error and continues when deleteExpiredRefreshTokens throws', async () => {
    const error = new Error('DB failure')
    vi.mocked(deleteExpiredRefreshTokens).mockRejectedValueOnce(error)
    vi.mocked(deleteExpiredRefreshTokens).mockResolvedValueOnce(2)

    cleanupExpiredRefreshTokens.start()
    await vi.advanceTimersByTimeAsync(ONE_HOUR_MS)

    expect(vi.mocked(logger.error)).toHaveBeenCalledWith(
      { error },
      'Expired refresh token cleanup failed',
    )
    expect(vi.mocked(logger.info)).not.toHaveBeenCalledWith(
      expect.anything(),
      'Expired refresh token cleanup completed',
    )

    await vi.advanceTimersByTimeAsync(ONE_HOUR_MS)

    expect(vi.mocked(deleteExpiredRefreshTokens)).toHaveBeenCalledTimes(2)
    expect(vi.mocked(logger.info)).toHaveBeenCalledWith(
      { processedCount: 2 },
      'Expired refresh token cleanup completed',
    )
  })

  it('overlap guard prevents concurrent runs', async () => {
    let resolveFirst!: (value: number) => void
    const firstRunPromise = new Promise<number>((resolve) => {
      resolveFirst = resolve
    })
    vi.mocked(deleteExpiredRefreshTokens).mockReturnValueOnce(firstRunPromise)

    cleanupExpiredRefreshTokens.start()
    await vi.advanceTimersByTimeAsync(ONE_HOUR_MS)

    await vi.advanceTimersByTimeAsync(ONE_HOUR_MS)

    expect(vi.mocked(deleteExpiredRefreshTokens)).toHaveBeenCalledOnce()

    resolveFirst(1)
    await vi.advanceTimersByTimeAsync(0)

    await vi.advanceTimersByTimeAsync(ONE_HOUR_MS)
    expect(vi.mocked(deleteExpiredRefreshTokens)).toHaveBeenCalledTimes(2)
  })

  it('stop cancels scheduled runs', async () => {
    vi.mocked(deleteExpiredRefreshTokens).mockResolvedValue(0)

    cleanupExpiredRefreshTokens.start()
    cleanupExpiredRefreshTokens.stop()
    await vi.advanceTimersByTimeAsync(ONE_HOUR_MS * 3)

    expect(vi.mocked(deleteExpiredRefreshTokens)).not.toHaveBeenCalled()
  })
})
