import { HttpStatus } from '@keimelion/sdk/enums'
import type { AdminStatsGetResponseParsed } from '@keimelion/sdk/schemas'
import { subtractDays, toUtcIsoDate } from '../../../shared/utils/time.js'
import type { ServiceResult } from '../../../shared/types/service.js'
import { findDailyStatsBetween } from './admin-stats.repository.js'
import { toAdminDailyStats } from './admin-stats.mapper.js'

// The window is the `days` UTC days before today: today is never stored, it is not over yet.
// A day without a row (job not run) is left out, never zero-filled.
export async function getDailyStats(
  days: number,
): Promise<ServiceResult<AdminStatsGetResponseParsed>> {
  const now = new Date()
  const rows = await findDailyStatsBetween(toUtcIsoDate(subtractDays(now, days)), toUtcIsoDate(now))
  return { data: { items: rows.map(toAdminDailyStats) }, httpStatus: HttpStatus.OK }
}
