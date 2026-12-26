import { describe, expect, it } from 'vitest'
import {
  ADMIN_STATS_DEFAULT_DAYS,
  ADMIN_STATS_MAX_DAYS,
  ADMIN_STATS_MIN_DAYS,
  adminStatsGetQuerySchema,
  adminStatsGetResponseSchema,
} from '../../src/schemas/admin/stats/admin-daily-stats.js'
import { buildAdminDailyStatsWire } from '../fixtures.js'

describe('adminStatsGetQuerySchema', () => {
  it('defaults days to the default window', () => {
    expect(adminStatsGetQuerySchema.parse({})).toEqual({ days: ADMIN_STATS_DEFAULT_DAYS })
  })

  it('coerces days from a query string', () => {
    expect(adminStatsGetQuerySchema.parse({ days: '7' })).toEqual({ days: 7 })
  })

  it('accepts both bounds', () => {
    expect(adminStatsGetQuerySchema.safeParse({ days: ADMIN_STATS_MIN_DAYS }).success).toBe(true)
    expect(adminStatsGetQuerySchema.safeParse({ days: ADMIN_STATS_MAX_DAYS }).success).toBe(true)
  })

  it.each([
    ['zero', '0', `days must be at least ${String(ADMIN_STATS_MIN_DAYS)}`],
    [
      'above the max',
      String(ADMIN_STATS_MAX_DAYS + 1),
      `days must be at most ${String(ADMIN_STATS_MAX_DAYS)}`,
    ],
    ['a decimal', '1.5', 'days must be an integer'],
  ])('rejects %s with a targeted message', (_label, days, message) => {
    const result = adminStatsGetQuerySchema.safeParse({ days })

    expect(result.success).toBe(false)
    expect(result.error?.issues[0]?.message).toBe(message)
  })

  it('rejects a non-numeric value', () => {
    expect(adminStatsGetQuerySchema.safeParse({ days: 'week' }).success).toBe(false)
  })
})

describe('adminStatsGetResponseSchema', () => {
  it('keeps the date as an ISO date string and decodes computedAt into a Date', () => {
    const parsed = adminStatsGetResponseSchema.parse({ items: [buildAdminDailyStatsWire()] })

    expect(parsed.items[0]?.date).toBe('2026-11-04')
    expect(parsed.items[0]?.computedAt).toBeInstanceOf(Date)
    expect(parsed.items[0]?.listItemsAdded).toBe(41)
  })

  it('accepts an empty window', () => {
    expect(adminStatsGetResponseSchema.parse({ items: [] })).toEqual({ items: [] })
  })

  it('rejects a negative counter and a timestamp in place of the date', () => {
    const wire = buildAdminDailyStatsWire()

    expect(
      adminStatsGetResponseSchema.safeParse({ items: [{ ...wire, newUsers: -1 }] }).success,
    ).toBe(false)
    expect(
      adminStatsGetResponseSchema.safeParse({
        items: [{ ...wire, date: '2026-11-04T00:00:00.000Z' }],
      }).success,
    ).toBe(false)
  })
})
