import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

vi.mock('../../db/entities/reservations/reservations.repository.js', () => ({
  anonymizeGuestReservationsBefore: vi.fn(),
}))

vi.mock('../../shared/utils/logger.js', () => ({
  logger: {
    info: vi.fn(),
    error: vi.fn(),
  },
}))

import { env } from '../../config/env.js'
import { anonymizeGuestReservationsBefore } from '../../db/entities/reservations/reservations.repository.js'
import { logger } from '../../shared/utils/logger.js'
import { ONE_DAY_MS } from '../../shared/utils/time.js'
import { purgeGuestReservationData } from './purge-guest-reservation-data.js'

const START = new Date('2027-08-30T10:00:00.000Z')

describe('purge-guest-reservation-data cron job', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(START)
    vi.clearAllMocks()
  })

  afterEach(() => {
    purgeGuestReservationData.stop()
    vi.useRealTimers()
  })

  it('does not run at startup', () => {
    purgeGuestReservationData.start()

    expect(anonymizeGuestReservationsBefore).not.toHaveBeenCalled()
  })

  it('anonymizes guest reservations past the retention in calendar months and logs the count', async () => {
    vi.mocked(anonymizeGuestReservationsBefore).mockResolvedValueOnce(3)

    purgeGuestReservationData.start()
    await vi.advanceTimersByTimeAsync(ONE_DAY_MS)

    expect(env.GUEST_RESERVATION_RETENTION_MONTHS).toBe(6)
    // first run fires on 2027-08-31 at 03:30 UTC: 6 calendar months earlier clamps to Feb 28
    expect(anonymizeGuestReservationsBefore).toHaveBeenCalledExactlyOnceWith(
      new Date('2027-02-28T03:30:00.000Z'),
    )
    expect(logger.info).toHaveBeenCalledWith(
      { processedCount: 3 },
      'Guest reservation data purge completed',
    )
  })

  it('logs the error and keeps running when the purge throws', async () => {
    const error = new Error('DB failure')
    vi.mocked(anonymizeGuestReservationsBefore).mockRejectedValueOnce(error)
    vi.mocked(anonymizeGuestReservationsBefore).mockResolvedValueOnce(0)

    purgeGuestReservationData.start()
    await vi.advanceTimersByTimeAsync(ONE_DAY_MS)

    expect(logger.error).toHaveBeenCalledWith({ error }, 'Guest reservation data purge failed')

    await vi.advanceTimersByTimeAsync(ONE_DAY_MS)

    expect(anonymizeGuestReservationsBefore).toHaveBeenCalledTimes(2)
  })

  it('stop cancels scheduled runs', async () => {
    purgeGuestReservationData.start()
    purgeGuestReservationData.stop()
    await vi.advanceTimersByTimeAsync(ONE_DAY_MS * 3)

    expect(anonymizeGuestReservationsBefore).not.toHaveBeenCalled()
  })
})
