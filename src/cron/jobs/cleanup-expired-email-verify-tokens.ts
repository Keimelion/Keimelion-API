import { env } from '../../config/env.js'
import { clearExpiredEmailVerifyTokens } from '../../db/entities/users/users.repository.js'
import { createCronJob } from '../create-cron-job.js'

// GDPR data minimisation: the verify-email token is kept after verification (idempotent link),
// so once expired its hash is cleared instead of lingering on the row forever.
export const cleanupExpiredEmailVerifyTokens = createCronJob({
  name: 'Expired email verify token cleanup',
  intervalMs: env.EMAIL_VERIFY_TOKEN_CLEANUP_INTERVAL_MS,
  run: () => clearExpiredEmailVerifyTokens(new Date()),
})
