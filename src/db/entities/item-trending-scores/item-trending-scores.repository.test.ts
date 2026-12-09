import { describe, it, expect, vi, beforeEach } from 'vitest'
import { drizzle } from 'drizzle-orm/postgres-js'
import { db } from '../../client.js'
import * as schema from '../index.js'
import { itemTrendingScores } from './item-trending-scores.schema.js'
import {
  replaceItemTrendingScores,
  trendingScoreExtras,
} from './item-trending-scores.repository.js'
import type { TrendingScoreComputation } from './item-trending-scores.repository.js'

const renderingDb = drizzle.mock({ schema })

const START_7D = new Date('2026-12-02T12:00:00.000Z')
const START_30D = new Date('2026-11-09T12:00:00.000Z')
const COMPUTED_AT = new Date('2026-12-09T12:00:00.000Z')
const COMPUTATION: TrendingScoreComputation = {
  windowStarts: { start7d: START_7D, start30d: START_30D },
  weights: { reservations7d: 3, reservations30d: 1, listAdds7d: 2, listAdds30d: 1 },
  computedAt: COMPUTED_AT,
}

const RESERVATIONS_7D =
  'count("reservations"."id") filter (where "reservations"."created_at" >= $2)::integer'
const RESERVATIONS_30D =
  'count("reservations"."id") filter (where "reservations"."created_at" >= $4)::integer'
const LIST_ADDS_7D =
  'count(distinct "list_items"."list_id") filter (where "list_items"."created_at" >= $6)::integer'
const LIST_ADDS_30D =
  'count(distinct "list_items"."list_id") filter (where "list_items"."created_at" >= $8)::integer'

interface InsertSelectMock {
  select: ReturnType<typeof vi.fn>
  returning: ReturnType<typeof vi.fn>
}

function mockInsertSelect(insertedItemIds: string[]): InsertSelectMock {
  const returning = vi.fn().mockResolvedValueOnce(insertedItemIds.map((itemId) => ({ itemId })))
  const select = vi.fn(() => ({ returning }))
  vi.mocked(db.insert).mockReturnValueOnce({ select } as never)
  return { select, returning }
}

async function renderRecompute(): Promise<{ sql: string; params: unknown[] }> {
  const { select } = mockInsertSelect([])
  await replaceItemTrendingScores(COMPUTATION)
  const query = select.mock.calls[0]?.[0] as { toSQL: () => { sql: string; params: unknown[] } }
  return query.toSQL()
}

describe('replaceItemTrendingScores', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('weights the counts: 3 × reservations 7d + 1 × reservations 30d + 2 × lists 7d + 1 × lists 30d', async () => {
    const { sql, params } = await renderRecompute()

    expect(sql).toContain(
      `($1::integer * ${RESERVATIONS_7D} + $3::integer * ${RESERVATIONS_30D} + $5::integer * ${LIST_ADDS_7D} + $7::integer * ${LIST_ADDS_30D}) as "score"`,
    )
    expect(params.slice(0, 8)).toEqual([
      3,
      START_7D.toISOString(),
      1,
      START_30D.toISOString(),
      2,
      START_7D.toISOString(),
      1,
      START_30D.toISOString(),
    ])
  })

  it('counts each activity from its window start, inclusive, and stores the four counts', async () => {
    const { sql } = await renderRecompute()

    expect(sql).toMatch(
      /"reservations"\."created_at" >= \$9\)::integer as "reservations_7d", .+"reservations"\."created_at" >= \$10\)::integer as "reservations_30d", .+"list_items"\."created_at" >= \$11\)::integer as "list_adds_7d", .+"list_items"\."created_at" >= \$12\)::integer as "list_adds_30d"/,
    )
  })

  it('counts distinct lists, so a list holding the item counts once whatever its reservations', async () => {
    const { sql } = await renderRecompute()

    expect(sql).toContain('count(distinct "list_items"."list_id")')
    expect(sql).not.toContain('count("list_items"')
  })

  it('reaches reservations through their list item and keeps list items added before the window that got a recent reservation', async () => {
    const { sql, params } = await renderRecompute()

    expect(sql).toContain(
      'from "list_items" left join "reservations" on ("reservations"."list_item_id" = "list_items"."id" and "reservations"."created_at" >= $16) where ("list_items"."created_at" >= $17 or "reservations"."id" is not null) group by "list_items"."item_id"',
    )
    expect(params.slice(15, 17)).toEqual([START_30D.toISOString(), START_30D.toISOString()])
  })

  it('counts only live reservations: a cancelled one is deleted, nothing filters on a status', async () => {
    const { sql } = await renderRecompute()

    expect(sql).not.toMatch(/status|deleted_at|cancel/)
  })

  it('stores only the items with a positive score', async () => {
    const { sql, params } = await renderRecompute()

    expect(sql).toMatch(/ having \(.+\) > \$26$/)
    expect(params[25]).toBe(0)
  })

  it('stamps every row with the computation time', async () => {
    const { sql, params } = await renderRecompute()

    expect(sql).toContain(
      '$13::timestamptz as "computed_at", $14::timestamptz as "created_at", $15::timestamptz as "updated_at"',
    )
    expect(params.slice(12, 15)).toEqual(Array<string>(3).fill(COMPUTED_AT.toISOString()))
  })

  it('replaces the previous scores in one transaction: delete everything, then insert, and returns the stored count', async () => {
    const { select } = mockInsertSelect(['item-1', 'item-2'])

    const storedCount = await replaceItemTrendingScores(COMPUTATION)

    expect(storedCount).toBe(2)
    expect(vi.mocked(db.transaction)).toHaveBeenCalledOnce()
    expect(vi.mocked(db.delete)).toHaveBeenCalledExactlyOnceWith(itemTrendingScores)
    expect(vi.mocked(db.insert)).toHaveBeenCalledExactlyOnceWith(itemTrendingScores)
    expect(vi.mocked(db.delete).mock.invocationCallOrder[0]).toBeLessThan(
      select.mock.invocationCallOrder[0] ?? 0,
    )
  })

  it('propagates a failure of the insert, so the transaction rolls back and keeps the previous scores', async () => {
    const returning = vi.fn().mockRejectedValueOnce(new Error('DB failure'))
    vi.mocked(db.insert).mockReturnValueOnce({ select: vi.fn(() => ({ returning })) } as never)

    await expect(replaceItemTrendingScores(COMPUTATION)).rejects.toThrow('DB failure')
  })
})

describe('trendingScoreExtras', () => {
  it('reads the stored score of the aliased item, defaulting to 0 without a row', () => {
    const query = renderingDb.query.items.findMany({ extras: trendingScoreExtras }).toSQL()

    expect(query.sql).toContain(
      'coalesce((select "score" from "item_trending_scores" where "item_trending_scores"."item_id" = "items"."id"), 0) as "trending_score"',
    )
  })
})
