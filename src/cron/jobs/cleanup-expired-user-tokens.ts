import { deleteExpiredUserTokens } from '../../db/entities/user-tokens/user-tokens.repository.js'
import { createCronJob } from '../create-cron-job.js'

const USER_TOKEN_CLEANUP_SCHEDULE = '35 * * * *'

// GDPR data minimisation: a link that was never used, or a verification link kept after its use, is
// not stored past its expiry.
export const cleanupExpiredUserTokens = createCronJob({
  name: 'Expired user token cleanup',
  schedule: USER_TOKEN_CLEANUP_SCHEDULE,
  run: () => deleteExpiredUserTokens(new Date()),
})
