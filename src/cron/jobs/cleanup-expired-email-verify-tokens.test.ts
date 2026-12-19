import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

vi.mock('../../db/entities/users/users.repository.js', () => ({
  clearExpiredEmailVerifyTokens: vi.fn(),
}))

vi.mock('../../shared/utils/logger.js', () => ({
  logger: {
    info: vi.fn(),
    error: vi.fn(),
  },
}))

import { clearExpiredEmailVerifyTokens } from '../../db/entities/users/users.repository.js'
import { logger } from '../../shared/utils/logger.js'
import { ONE_HOUR_MS } from '../../shared/utils/time.js'
import { cleanupExpiredEmailVerifyTokens } from './cleanup-expired-email-verify-tokens.js'

const FROZEN_START = new Date('2026-06-01T00:00:00.000Z')
const FIRST_RUN_AT = new Date('2026-06-01T00:35:00.000Z')

describe('cleanup-expired-email-verify-tokens cron job', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(FROZEN_START)
    vi.clearAllMocks()
  })

  afterEach(() => {
    cleanupExpiredEmailVerifyTokens.stop()
    vi.useRealTimers()
  })

  it('does not run at startup', () => {
    cleanupExpiredEmailVerifyTokens.start()

    expect(vi.mocked(clearExpiredEmailVerifyTokens)).not.toHaveBeenCalled()
  })

  it('clears the tokens expired at run time, hourly at :35 UTC, and logs the cleared count', async () => {
    vi.mocked(clearExpiredEmailVerifyTokens).mockResolvedValueOnce(4)

    cleanupExpiredEmailVerifyTokens.start()
    await vi.advanceTimersByTimeAsync(ONE_HOUR_MS)

    expect(vi.mocked(clearExpiredEmailVerifyTokens)).toHaveBeenCalledExactlyOnceWith(FIRST_RUN_AT)
    expect(vi.mocked(logger.info)).toHaveBeenCalledWith(
      { processedCount: 4 },
      'Expired email verify token cleanup completed',
    )
  })

  it('logs the error and keeps running when the cleanup throws', async () => {
    const error = new Error('DB failure')
    vi.mocked(clearExpiredEmailVerifyTokens).mockRejectedValueOnce(error)
    vi.mocked(clearExpiredEmailVerifyTokens).mockResolvedValueOnce(0)

    cleanupExpiredEmailVerifyTokens.start()
    await vi.advanceTimersByTimeAsync(ONE_HOUR_MS)

    expect(vi.mocked(logger.error)).toHaveBeenCalledWith(
      { error },
      'Expired email verify token cleanup failed',
    )

    await vi.advanceTimersByTimeAsync(ONE_HOUR_MS)

    expect(vi.mocked(clearExpiredEmailVerifyTokens)).toHaveBeenCalledTimes(2)
  })

  it('stop cancels scheduled runs', async () => {
    vi.mocked(clearExpiredEmailVerifyTokens).mockResolvedValue(0)

    cleanupExpiredEmailVerifyTokens.start()
    cleanupExpiredEmailVerifyTokens.stop()
    await vi.advanceTimersByTimeAsync(ONE_HOUR_MS * 3)

    expect(vi.mocked(clearExpiredEmailVerifyTokens)).not.toHaveBeenCalled()
  })
})
