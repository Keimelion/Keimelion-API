import { env } from '../config/env.js'
import type { CronJob } from './create-cron-job.js'
import { affiliateUrlGeneration } from './jobs/generate-affiliate-urls.js'
import { cleanupExpiredAccessTokens } from './jobs/cleanup-expired-access-tokens.js'
import { cleanupExpiredRefreshTokens } from './jobs/cleanup-expired-refresh-tokens.js'
import { cleanupExpiredExtensionCodes } from './jobs/cleanup-expired-extension-codes.js'
import { purgeResolvedListInvites } from './jobs/purge-resolved-list-invites.js'
import { cleanupExpiredEmailVerifyTokens } from './jobs/cleanup-expired-email-verify-tokens.js'
import { cleanupExpiredEmailChanges } from './jobs/cleanup-expired-email-changes.js'
import { cleanupOrphanImages } from './jobs/cleanup-orphan-images.js'
import { fxRatesRefresh } from './jobs/fx-rates-refresh.js'
import { hardDeleteInactiveUsers } from './jobs/hard-delete-inactive-users.js'
import { markInactiveUsersJob } from './jobs/mark-inactive-users.js'
import { purgeGuestReservationData } from './jobs/purge-guest-reservation-data.js'
import { sendReservationDigestsJob } from './jobs/send-reservation-digests.js'
import { computeDailyStatsJob } from './jobs/compute-daily-stats.js'
import { computeTrendingScoresJob } from './jobs/compute-trending-scores.js'

const jobs: CronJob[] = [
  cleanupExpiredAccessTokens,
  cleanupExpiredRefreshTokens,
  cleanupExpiredExtensionCodes,
  purgeResolvedListInvites,
  cleanupExpiredEmailVerifyTokens,
  cleanupExpiredEmailChanges,
  hardDeleteInactiveUsers,
  markInactiveUsersJob,
  cleanupOrphanImages,
  purgeGuestReservationData,
  sendReservationDigestsJob,
  affiliateUrlGeneration,
  computeDailyStatsJob,
  computeTrendingScoresJob,
  ...(env.FX_REFRESH_ENABLED ? [fxRatesRefresh] : []),
]

export function startCronJobs(): void {
  for (const job of jobs) job.start()
}

export function stopCronJobs(): void {
  for (const job of jobs) job.stop()
}
