import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

vi.mock('../../db/entities/users/users.repository.js', () => ({
  clearExpiredEmailChanges: vi.fn(),
}))

vi.mock('../../shared/utils/logger.js', () => ({
  logger: {
    info: vi.fn(),
    error: vi.fn(),
  },
}))

import { clearExpiredEmailChanges } from '../../db/entities/users/users.repository.js'
import { logger } from '../../shared/utils/logger.js'
import { ONE_HOUR_MS } from '../../shared/utils/time.js'
import { cleanupExpiredEmailChanges } from './cleanup-expired-email-changes.js'

const FROZEN_START = new Date('2026-06-01T00:00:00.000Z')
const FIRST_RUN_AT = new Date('2026-06-01T00:50:00.000Z')

describe('cleanup-expired-email-changes cron job', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(FROZEN_START)
    vi.clearAllMocks()
  })

  afterEach(() => {
    cleanupExpiredEmailChanges.stop()
    vi.useRealTimers()
  })

  it('does not run at startup', () => {
    cleanupExpiredEmailChanges.start()

    expect(vi.mocked(clearExpiredEmailChanges)).not.toHaveBeenCalled()
  })

  it('clears the requests expired at run time, hourly at :50 UTC, and logs the cleared count', async () => {
    vi.mocked(clearExpiredEmailChanges).mockResolvedValueOnce(4)

    cleanupExpiredEmailChanges.start()
    await vi.advanceTimersByTimeAsync(ONE_HOUR_MS)

    expect(vi.mocked(clearExpiredEmailChanges)).toHaveBeenCalledExactlyOnceWith(FIRST_RUN_AT)
    expect(vi.mocked(logger.info)).toHaveBeenCalledWith(
      { processedCount: 4 },
      'Expired email change cleanup completed',
    )
  })

  it('logs the error and keeps running when the cleanup throws', async () => {
    const error = new Error('DB failure')
    vi.mocked(clearExpiredEmailChanges).mockRejectedValueOnce(error)
    vi.mocked(clearExpiredEmailChanges).mockResolvedValueOnce(0)

    cleanupExpiredEmailChanges.start()
    await vi.advanceTimersByTimeAsync(ONE_HOUR_MS)

    expect(vi.mocked(logger.error)).toHaveBeenCalledWith(
      { error },
      'Expired email change cleanup failed',
    )

    await vi.advanceTimersByTimeAsync(ONE_HOUR_MS)

    expect(vi.mocked(clearExpiredEmailChanges)).toHaveBeenCalledTimes(2)
  })

  it('stop cancels scheduled runs', async () => {
    vi.mocked(clearExpiredEmailChanges).mockResolvedValue(0)

    cleanupExpiredEmailChanges.start()
    cleanupExpiredEmailChanges.stop()
    await vi.advanceTimersByTimeAsync(ONE_HOUR_MS * 3)

    expect(vi.mocked(clearExpiredEmailChanges)).not.toHaveBeenCalled()
  })
})
