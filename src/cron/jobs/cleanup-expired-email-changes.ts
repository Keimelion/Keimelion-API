import { deleteExpiredEmailChangeRequests } from '../../db/entities/email-change-requests/email-change-requests.repository.js'
import { createCronJob } from '../create-cron-job.js'

const EMAIL_CHANGE_CLEANUP_SCHEDULE = '50 * * * *'

// GDPR data minimisation: an address that was never confirmed is not kept once its link has expired.
export const cleanupExpiredEmailChanges = createCronJob({
  name: 'Expired email change cleanup',
  schedule: EMAIL_CHANGE_CLEANUP_SCHEDULE,
  run: () => deleteExpiredEmailChangeRequests(new Date()),
})
