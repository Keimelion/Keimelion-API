import { deleteExpiredExtensionCodes } from '../../db/entities/extension-codes/extension-codes.repository.js'
import { createCronJob } from '../create-cron-job.js'

const EXTENSION_CODE_CLEANUP_SCHEDULE = '25 * * * *'

export const cleanupExpiredExtensionCodes = createCronJob({
  name: 'Expired extension code cleanup',
  schedule: EXTENSION_CODE_CLEANUP_SCHEDULE,
  run: deleteExpiredExtensionCodes,
})
