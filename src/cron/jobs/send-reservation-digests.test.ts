import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

vi.mock('../../db/entities/reservation-digests/reservation-digests.repository.js', () => ({
  findDueReservationDigests: vi.fn(),
  claimReservationDigests: vi.fn(),
}))

vi.mock('../../shared/mail/mail.sender.js', () => ({ sendMail: vi.fn() }))

vi.mock('../../shared/utils/logger.js', () => ({
  logger: {
    info: vi.fn(),
    error: vi.fn(),
  },
}))

import {
  claimReservationDigests,
  findDueReservationDigests,
} from '../../db/entities/reservation-digests/reservation-digests.repository.js'
import type { DueReservationDigest } from '../../db/entities/reservation-digests/reservation-digests.repository.js'
import { sendMail } from '../../shared/mail/mail.sender.js'
import type { SendMailInput } from '../../shared/mail/mail.sender.js'
import { logger } from '../../shared/utils/logger.js'
import { ONE_DAY_MS, ONE_HOUR_MS } from '../../shared/utils/time.js'
import { sendReservationDigestsJob } from './send-reservation-digests.js'

const FROZEN_START = new Date('2026-06-01T00:10:00.000Z')
const RUN_AT = new Date('2026-06-01T01:00:00.000Z')
const PERIOD_START = new Date(RUN_AT.getTime() - ONE_DAY_MS)
const MAIL_SENT = { isSuccess: true as const, messageId: 'message-1' }

const OWNER_DIGEST: DueReservationDigest = {
  listId: '00000000-0000-0000-0000-0000000000a1',
  listTitle: 'Noël',
  userId: '00000000-0000-0000-0000-0000000000b1',
  email: 'owner@example.com',
  locale: 'fr',
  reservationCount: 2,
}

const EDITOR_DIGEST: DueReservationDigest = {
  listId: '00000000-0000-0000-0000-0000000000a1',
  listTitle: 'Noël',
  userId: '00000000-0000-0000-0000-0000000000b2',
  email: 'editor@example.com',
  locale: 'en',
  reservationCount: 1,
}

function toKey(digest: DueReservationDigest): { listId: string; userId: string } {
  return { listId: digest.listId, userId: digest.userId }
}

function sentMails(): SendMailInput[] {
  return vi.mocked(sendMail).mock.calls.map(([mail]) => mail)
}

describe('send-reservation-digests cron job', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(FROZEN_START)
    vi.clearAllMocks()
    vi.mocked(sendMail).mockResolvedValue(MAIL_SENT)
  })

  afterEach(() => {
    sendReservationDigestsJob.stop()
    vi.useRealTimers()
  })

  it('does not run at startup', () => {
    sendReservationDigestsJob.start()

    expect(vi.mocked(findDueReservationDigests)).not.toHaveBeenCalled()
  })

  it('claims the digests due over the last day and emails each recipient in their own language at the top of the hour', async () => {
    vi.mocked(findDueReservationDigests).mockResolvedValueOnce([OWNER_DIGEST, EDITOR_DIGEST])
    vi.mocked(claimReservationDigests).mockResolvedValueOnce([
      toKey(OWNER_DIGEST),
      toKey(EDITOR_DIGEST),
    ])

    sendReservationDigestsJob.start()
    await vi.advanceTimersByTimeAsync(ONE_HOUR_MS)

    expect(vi.mocked(findDueReservationDigests)).toHaveBeenCalledExactlyOnceWith({
      sentAt: RUN_AT,
      periodStart: PERIOD_START,
    })
    expect(vi.mocked(claimReservationDigests)).toHaveBeenCalledExactlyOnceWith(
      [toKey(OWNER_DIGEST), toKey(EDITOR_DIGEST)],
      { sentAt: RUN_AT, periodStart: PERIOD_START },
    )
    expect(sentMails().map((mail) => [mail.to, mail.subject])).toEqual([
      ['owner@example.com', '2 nouvelles réservations sur « Noël »'],
      ['editor@example.com', '1 new reservation on “Noël”'],
    ])
    expect(vi.mocked(logger.info)).toHaveBeenCalledWith(
      { processedCount: 2 },
      'Reservation digest emails completed',
    )
  })

  it('only emails the digests it claimed, so a digest already sent today is never sent twice', async () => {
    vi.mocked(findDueReservationDigests).mockResolvedValueOnce([OWNER_DIGEST, EDITOR_DIGEST])
    vi.mocked(claimReservationDigests).mockResolvedValueOnce([toKey(EDITOR_DIGEST)])

    sendReservationDigestsJob.start()
    await vi.advanceTimersByTimeAsync(ONE_HOUR_MS)

    expect(sentMails().map((mail) => mail.to)).toEqual(['editor@example.com'])
  })

  it('counts only the digests the provider accepted', async () => {
    vi.mocked(findDueReservationDigests).mockResolvedValueOnce([OWNER_DIGEST, EDITOR_DIGEST])
    vi.mocked(claimReservationDigests).mockResolvedValueOnce([
      toKey(OWNER_DIGEST),
      toKey(EDITOR_DIGEST),
    ])
    vi.mocked(sendMail).mockResolvedValueOnce({ isSuccess: false, reason: 'provider_error' })

    sendReservationDigestsJob.start()
    await vi.advanceTimersByTimeAsync(ONE_HOUR_MS)

    expect(sendMail).toHaveBeenCalledTimes(2)
    expect(vi.mocked(logger.info)).toHaveBeenCalledWith(
      { processedCount: 1 },
      'Reservation digest emails completed',
    )
  })

  it('sends nothing when no digest is due', async () => {
    vi.mocked(findDueReservationDigests).mockResolvedValueOnce([])
    vi.mocked(claimReservationDigests).mockResolvedValueOnce([])

    sendReservationDigestsJob.start()
    await vi.advanceTimersByTimeAsync(ONE_HOUR_MS)

    expect(sendMail).not.toHaveBeenCalled()
    expect(vi.mocked(logger.info)).toHaveBeenCalledWith(
      { processedCount: 0 },
      'Reservation digest emails completed',
    )
  })

  it('logs the error and keeps running when the query fails', async () => {
    const error = new Error('DB failure')
    vi.mocked(findDueReservationDigests).mockRejectedValueOnce(error)
    vi.mocked(findDueReservationDigests).mockResolvedValueOnce([])
    vi.mocked(claimReservationDigests).mockResolvedValue([])

    sendReservationDigestsJob.start()
    await vi.advanceTimersByTimeAsync(ONE_HOUR_MS * 2)

    expect(vi.mocked(logger.error)).toHaveBeenCalledWith(
      { error },
      'Reservation digest emails failed',
    )
    expect(vi.mocked(findDueReservationDigests)).toHaveBeenCalledTimes(2)
  })
})
