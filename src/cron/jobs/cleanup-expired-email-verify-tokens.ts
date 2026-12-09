import { clearExpiredEmailVerifyTokens } from '../../db/entities/users/users.repository.js'
import { createCronJob } from '../create-cron-job.js'

const EMAIL_VERIFY_TOKEN_CLEANUP_SCHEDULE = '35 * * * *'

// GDPR data minimisation: the verify-email token is kept after verification (idempotent link),
// so once expired its hash is cleared instead of lingering on the row forever.
export const cleanupExpiredEmailVerifyTokens = createCronJob({
  name: 'Expired email verify token cleanup',
  schedule: EMAIL_VERIFY_TOKEN_CLEANUP_SCHEDULE,
  run: () => clearExpiredEmailVerifyTokens(new Date()),
})
