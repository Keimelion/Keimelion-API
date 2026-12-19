import { deleteExpiredRefreshTokens } from '../../db/entities/refresh-tokens/refresh-tokens.repository.js'
import { createCronJob } from '../create-cron-job.js'

const REFRESH_TOKEN_CLEANUP_SCHEDULE = '20 * * * *'

export const cleanupExpiredRefreshTokens = createCronJob({
  name: 'Expired refresh token cleanup',
  schedule: REFRESH_TOKEN_CLEANUP_SCHEDULE,
  run: deleteExpiredRefreshTokens,
})
