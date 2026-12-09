import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { SQL } from 'drizzle-orm'
import { PgDialect } from 'drizzle-orm/pg-core'
import { db } from '../../client.js'
import { dailyStats } from './daily-stats.schema.js'
import {
  countDailyActivity,
  hasDailyStatsForDate,
  upsertDailyStats,
} from './daily-stats.repository.js'

const WINDOW = {
  start: new Date('2026-12-08T00:00:00.000Z'),
  end: new Date('2026-12-09T00:00:00.000Z'),
}
const COUNTS = {
  newUsers: 1,
  activeUsers: 2,
  itemsCreated: 3,
  reservationsCreated: 4,
  listsCreated: 5,
  listItemsAdded: 6,
}
const COMPUTED_AT = new Date('2026-12-09T00:10:00.000Z')

function mockCountQuery(total: number): { where: ReturnType<typeof vi.fn> } {
  const chain = { from: vi.fn(), where: vi.fn().mockResolvedValueOnce([{ count: total }]) }
  chain.from.mockReturnValue(chain)
  vi.mocked(db.select).mockReturnValueOnce(chain as never)
  return chain
}

function renderCondition(where: ReturnType<typeof vi.fn>): { sql: string; params: unknown[] } {
  return new PgDialect().sqlToQuery(where.mock.calls[0]?.[0] as SQL)
}

describe('countDailyActivity', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('counts each counter over the half-open [day 00:00, next day 00:00) window', async () => {
    const chains = Object.values(COUNTS).map((total) => mockCountQuery(total))

    const counts = await countDailyActivity(WINDOW)

    expect(counts).toEqual(COUNTS)
    expect(chains.map((chain) => renderCondition(chain.where).sql)).toEqual([
      '("users"."created_at" >= $1 and "users"."created_at" < $2)',
      '("users"."last_active_at" >= $1 and "users"."last_active_at" < $2)',
      '("items"."created_at" >= $1 and "items"."created_at" < $2)',
      '("reservations"."created_at" >= $1 and "reservations"."created_at" < $2)',
      '("lists"."created_at" >= $1 and "lists"."created_at" < $2)',
      '("list_items"."created_at" >= $1 and "list_items"."created_at" < $2)',
    ])
    for (const chain of chains) {
      expect(renderCondition(chain.where).params).toEqual([
        WINDOW.start.toISOString(),
        WINDOW.end.toISOString(),
      ])
    }
  })

  it('does not filter out soft-deleted rows', async () => {
    const chains = Object.values(COUNTS).map((total) => mockCountQuery(total))

    await countDailyActivity(WINDOW)

    for (const chain of chains) {
      expect(renderCondition(chain.where).sql).not.toContain('deleted_at')
    }
  })

  it('reads a missing count row as zero', async () => {
    Object.values(COUNTS).forEach(() => {
      const chain = { from: vi.fn(), where: vi.fn().mockResolvedValueOnce([]) }
      chain.from.mockReturnValue(chain)
      vi.mocked(db.select).mockReturnValueOnce(chain as never)
    })

    const counts = await countDailyActivity(WINDOW)

    expect(Object.values(counts)).toEqual([0, 0, 0, 0, 0, 0])
  })
})

describe('hasDailyStatsForDate', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it.each([
    [[{ date: '2026-12-08' }], true],
    [[], false],
  ])('looks the day up by its primary key (%j -> %s)', async (rows, expected) => {
    const limit = vi.fn().mockResolvedValueOnce(rows)
    const chain = { from: vi.fn(), where: vi.fn(), limit }
    chain.from.mockReturnValue(chain)
    chain.where.mockReturnValue(chain)
    vi.mocked(db.select).mockReturnValueOnce(chain as never)

    await expect(hasDailyStatsForDate('2026-12-08')).resolves.toBe(expected)

    expect(renderCondition(chain.where)).toMatchObject({
      sql: '"daily_stats"."date" = $1',
      params: ['2026-12-08'],
    })
  })
})

describe('upsertDailyStats', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('inserts the day or overwrites its existing row, keyed on the date', async () => {
    const onConflictDoUpdate = vi.fn().mockResolvedValueOnce(undefined)
    const values = vi.fn().mockReturnValueOnce({ onConflictDoUpdate })
    vi.mocked(db.insert).mockReturnValueOnce({ values } as never)

    await upsertDailyStats('2026-12-08', COUNTS, COMPUTED_AT)

    const fields = { ...COUNTS, computedAt: COMPUTED_AT, updatedAt: COMPUTED_AT }
    expect(vi.mocked(db.insert)).toHaveBeenCalledWith(dailyStats)
    expect(values).toHaveBeenCalledWith({ date: '2026-12-08', ...fields })
    expect(onConflictDoUpdate).toHaveBeenCalledWith({ target: dailyStats.date, set: fields })
  })
})
