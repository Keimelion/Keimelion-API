import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

vi.mock('../../db/entities/user-tokens/user-tokens.repository.js', () => ({
  deleteExpiredUserTokens: vi.fn(),
}))

vi.mock('../../shared/utils/logger.js', () => ({
  logger: {
    info: vi.fn(),
    error: vi.fn(),
  },
}))

import { deleteExpiredUserTokens } from '../../db/entities/user-tokens/user-tokens.repository.js'
import { logger } from '../../shared/utils/logger.js'
import { ONE_HOUR_MS } from '../../shared/utils/time.js'
import { cleanupExpiredUserTokens } from './cleanup-expired-user-tokens.js'

const FROZEN_START = new Date('2026-06-01T00:00:00.000Z')
const FIRST_RUN_AT = new Date('2026-06-01T00:35:00.000Z')

describe('cleanup-expired-user-tokens cron job', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(FROZEN_START)
    vi.clearAllMocks()
  })

  afterEach(() => {
    cleanupExpiredUserTokens.stop()
    vi.useRealTimers()
  })

  it('does not run at startup', () => {
    cleanupExpiredUserTokens.start()

    expect(vi.mocked(deleteExpiredUserTokens)).not.toHaveBeenCalled()
  })

  it('deletes the tokens expired at run time, hourly at :35 UTC, and logs the deleted count', async () => {
    vi.mocked(deleteExpiredUserTokens).mockResolvedValueOnce(4)

    cleanupExpiredUserTokens.start()
    await vi.advanceTimersByTimeAsync(ONE_HOUR_MS)

    expect(vi.mocked(deleteExpiredUserTokens)).toHaveBeenCalledExactlyOnceWith(FIRST_RUN_AT)
    expect(vi.mocked(logger.info)).toHaveBeenCalledWith(
      { processedCount: 4 },
      'Expired user token cleanup completed',
    )
  })

  it('logs the error and keeps running when the cleanup throws', async () => {
    const error = new Error('DB failure')
    vi.mocked(deleteExpiredUserTokens).mockRejectedValueOnce(error)
    vi.mocked(deleteExpiredUserTokens).mockResolvedValueOnce(0)

    cleanupExpiredUserTokens.start()
    await vi.advanceTimersByTimeAsync(ONE_HOUR_MS)

    expect(vi.mocked(logger.error)).toHaveBeenCalledWith(
      { error },
      'Expired user token cleanup failed',
    )

    await vi.advanceTimersByTimeAsync(ONE_HOUR_MS)

    expect(vi.mocked(deleteExpiredUserTokens)).toHaveBeenCalledTimes(2)
  })

  it('stop cancels scheduled runs', async () => {
    vi.mocked(deleteExpiredUserTokens).mockResolvedValue(0)

    cleanupExpiredUserTokens.start()
    cleanupExpiredUserTokens.stop()
    await vi.advanceTimersByTimeAsync(ONE_HOUR_MS * 3)

    expect(vi.mocked(deleteExpiredUserTokens)).not.toHaveBeenCalled()
  })
})
