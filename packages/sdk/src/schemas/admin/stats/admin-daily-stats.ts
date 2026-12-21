import { z } from 'zod'
import { isoDateSchema, isoDateTimeSchema } from '../../_shared/timestamp.js'

export const ADMIN_STATS_MIN_DAYS = 1
export const ADMIN_STATS_DEFAULT_DAYS = 30
export const ADMIN_STATS_MAX_DAYS = 365

const dailyCountSchema = z.number().int().nonnegative()

export const adminDailyStatsSchema = z.object({
  date: isoDateSchema,
  newUsers: dailyCountSchema,
  itemsCreated: dailyCountSchema,
  reservationsCreated: dailyCountSchema,
  listsCreated: dailyCountSchema,
  listItemsAdded: dailyCountSchema,
  computedAt: isoDateTimeSchema,
})

export type AdminDailyStatsInput = z.input<typeof adminDailyStatsSchema>
export type AdminDailyStatsParsed = z.output<typeof adminDailyStatsSchema>

export const adminStatsGetQuerySchema = z.object({
  days: z.coerce
    .number<number | string>()
    .int('days must be an integer')
    .min(ADMIN_STATS_MIN_DAYS, `days must be at least ${String(ADMIN_STATS_MIN_DAYS)}`)
    .max(ADMIN_STATS_MAX_DAYS, `days must be at most ${String(ADMIN_STATS_MAX_DAYS)}`)
    .default(ADMIN_STATS_DEFAULT_DAYS),
})

export type AdminStatsGetQueryInput = z.input<typeof adminStatsGetQuerySchema>
export type AdminStatsGetQueryParsed = z.output<typeof adminStatsGetQuerySchema>

export const adminStatsGetResponseSchema = z.object({
  items: z.array(adminDailyStatsSchema),
})

export type AdminStatsGetResponseInput = z.input<typeof adminStatsGetResponseSchema>
export type AdminStatsGetResponseParsed = z.output<typeof adminStatsGetResponseSchema>
