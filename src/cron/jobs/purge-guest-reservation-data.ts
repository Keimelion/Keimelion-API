import { env } from '../../config/env.js'
import { anonymizeGuestReservationsBefore } from '../../db/entities/reservations/reservations.repository.js'
import { subtractMonths } from '../../shared/utils/time.js'
import { createCronJob } from '../create-cron-job.js'

const GUEST_RESERVATION_PURGE_SCHEDULE = '30 3 * * *'

// GDPR storage limitation: the name, email, locale and manage token of a reservation made without an
// account are anonymized GUEST_RESERVATION_RETENTION_MONTHS after the later of the list's event date
// (if any) and the reservation date.
export const purgeGuestReservationData = createCronJob({
  name: 'Guest reservation data purge',
  schedule: GUEST_RESERVATION_PURGE_SCHEDULE,
  run: () =>
    anonymizeGuestReservationsBefore(
      subtractMonths(new Date(), env.GUEST_RESERVATION_RETENTION_MONTHS),
    ),
})
