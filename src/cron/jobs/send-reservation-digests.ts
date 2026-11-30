import { env } from '../../config/env.js'
import {
  claimReservationDigests,
  findDueReservationDigests,
} from '../../db/entities/reservation-digests/reservation-digests.repository.js'
import type {
  DueReservationDigest,
  ReservationDigestKey,
} from '../../db/entities/reservation-digests/reservation-digests.repository.js'
import { buildReservationDigestEmail } from '../../features/reservations/emails/reservation-digest.email.js'
import { sendMail } from '../../shared/mail/mail.sender.js'
import { ONE_DAY_MS } from '../../shared/utils/time.js'
import { createCronJob } from '../create-cron-job.js'

// Product rule: an owner or editor gets at most one "a gift was reserved" email a day per list.
// The job runs every RESERVATION_DIGEST_INTERVAL_MS, so a digest goes out within one interval of
// its day being over, whatever the process restarts.
const DIGEST_PERIOD_MS = ONE_DAY_MS

// At most once: digests are claimed before sending, so a provider failure skips that digest
// instead of risking a duplicate; the next one counts the reservations made after it.
async function runReservationDigests(): Promise<number> {
  const sentAt = new Date()
  const periodStart = new Date(sentAt.getTime() - DIGEST_PERIOD_MS)
  const dueDigests = await findDueReservationDigests(periodStart)
  const claimedKeys = await claimReservationDigests(dueDigests.map(toDigestKey), {
    sentAt,
    periodStart,
  })
  const claimedIds = new Set(claimedKeys.map(toDigestId))
  return sendReservationDigests(dueDigests.filter((digest) => claimedIds.has(toDigestId(digest))))
}

function toDigestKey(digest: DueReservationDigest): ReservationDigestKey {
  return { listId: digest.listId, userId: digest.userId }
}

function toDigestId(key: ReservationDigestKey): string {
  return `${key.listId}:${key.userId}`
}

// Sequential on purpose: keeps the job under the mail provider's request rate limit
async function sendReservationDigests(digests: DueReservationDigest[]): Promise<number> {
  let sentCount = 0
  for (const digest of digests) {
    const result = await sendMail({
      to: digest.email,
      ...buildReservationDigestEmail({
        locale: digest.locale,
        listId: digest.listId,
        listTitle: digest.listTitle,
        reservationCount: digest.reservationCount,
      }),
    })
    if (result.isSuccess) sentCount++
  }
  return sentCount
}

export const sendReservationDigestsJob = createCronJob({
  name: 'Reservation digest emails',
  intervalMs: env.RESERVATION_DIGEST_INTERVAL_MS,
  run: runReservationDigests,
})
