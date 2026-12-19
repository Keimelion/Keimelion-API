import { deleteExpiredAccessTokens } from '../../db/entities/access-tokens/access-tokens.repository.js'
import { createCronJob } from '../create-cron-job.js'

const ACCESS_TOKEN_CLEANUP_SCHEDULE = '5 * * * *'

export const cleanupExpiredAccessTokens = createCronJob({
  name: 'Expired JWT cleanup',
  schedule: ACCESS_TOKEN_CLEANUP_SCHEDULE,
  run: deleteExpiredAccessTokens,
})
