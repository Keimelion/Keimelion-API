import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import type { SQL } from 'drizzle-orm'
import { PgDialect } from 'drizzle-orm/pg-core'
import {
  ADMIN_STATS_DEFAULT_DAYS,
  ADMIN_STATS_MAX_DAYS,
  ADMIN_STATS_MIN_DAYS,
  adminStatsGetResponseSchema,
} from '@keimelion/sdk/schemas'
import { db } from '../../../db/client.js'
import { apiRequest } from '../../../shared/test/api-request.js'
import { generateTestToken, makeAccessTokenEntry } from '../../../shared/test/auth.js'
import {
  ADMIN_USER_FIXTURE as ADMIN_USER,
  makeAdminUser,
} from '../../../shared/test/fixtures/users.js'
import type { DailyStatsRow } from './admin-stats.mapper.js'

vi.mock('../../../shared/utils/logger.js', () => ({
  logger: {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  },
}))

const NOW = new Date('2026-12-09T08:30:00.000Z')

const NON_ADMIN_USER = makeAdminUser({
  id: '00000000-0000-0000-0000-000000000002',
  email: 'user@example.com',
  role: 'user',
})

function buildDailyStatsRow(overrides: Partial<DailyStatsRow> = {}): DailyStatsRow {
  return {
    date: '2026-12-08',
    newUsers: 12,
    activeUsers: 48,
    itemsCreated: 30,
    reservationsCreated: 7,
    listsCreated: 5,
    listItemsAdded: 41,
    computedAt: new Date('2026-12-09T00:10:00.000Z'),
    ...overrides,
  }
}

function mockAdminAuth(): void {
  vi.mocked(db.query.accessTokens.findFirst).mockResolvedValue(makeAccessTokenEntry(ADMIN_USER.id))
  vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(ADMIN_USER)
}

function mockNonAdminAuth(): void {
  vi.mocked(db.query.accessTokens.findFirst).mockResolvedValue(
    makeAccessTokenEntry(NON_ADMIN_USER.id),
  )
  vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(NON_ADMIN_USER)
}

function mockFindDailyStats(rows: DailyStatsRow[]): { where: ReturnType<typeof vi.fn> } {
  const orderBy = vi.fn().mockResolvedValueOnce(rows)
  const chain = { from: vi.fn(), where: vi.fn(), orderBy }
  chain.from.mockReturnValue(chain)
  chain.where.mockReturnValue(chain)
  vi.mocked(db.select).mockReturnValueOnce(chain as never)
  return chain
}

function renderWhere(where: ReturnType<typeof vi.fn>): { sql: string; params: unknown[] } {
  return new PgDialect().sqlToQuery(where.mock.calls[0]?.[0] as SQL)
}

async function requestStats(query = ''): Promise<Response> {
  const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
  mockAdminAuth()
  return apiRequest(`/v1/admin/stats${query}`, { token })
}

describe('GET /v1/admin/stats', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.useFakeTimers({ now: NOW, toFake: ['Date'] })
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('returns 200 with the stored daily rows, most recent first', async () => {
    const rows = [buildDailyStatsRow(), buildDailyStatsRow({ date: '2026-12-07', newUsers: 3 })]
    const chain = mockFindDailyStats(rows)

    const response = await requestStats()

    expect(response.status).toBe(200)
    const body = adminStatsGetResponseSchema.parse(await response.json())
    expect(body.items.map((day) => day.date)).toEqual(['2026-12-08', '2026-12-07'])
    expect(body.items[0]).toEqual({
      date: '2026-12-08',
      newUsers: 12,
      activeUsers: 48,
      itemsCreated: 30,
      reservationsCreated: 7,
      listsCreated: 5,
      listItemsAdded: 41,
      computedAt: new Date('2026-12-09T00:10:00.000Z'),
    })
    expect(renderWhere(chain.where).sql).toBe(
      '("daily_stats"."date" >= $1 and "daily_stats"."date" < $2)',
    )
  })

  it('defaults to the last 30 UTC days before today', async () => {
    const chain = mockFindDailyStats([])

    await requestStats()

    expect(ADMIN_STATS_DEFAULT_DAYS).toBe(30)
    expect(renderWhere(chain.where).params).toEqual(['2026-11-09', '2026-12-09'])
  })

  it('narrows the window to the requested number of days', async () => {
    const chain = mockFindDailyStats([])

    await requestStats('?days=7')

    expect(renderWhere(chain.where).params).toEqual(['2026-12-02', '2026-12-09'])
  })

  it('accepts the maximum window', async () => {
    const chain = mockFindDailyStats([])

    const response = await requestStats(`?days=${String(ADMIN_STATS_MAX_DAYS)}`)

    expect(response.status).toBe(200)
    expect(renderWhere(chain.where).params).toEqual(['2025-12-09', '2026-12-09'])
  })

  it('does not invent the days that have no stored row', async () => {
    mockFindDailyStats([buildDailyStatsRow(), buildDailyStatsRow({ date: '2026-12-01' })])

    const response = await requestStats('?days=10')

    const body = adminStatsGetResponseSchema.parse(await response.json())
    expect(body.items.map((day) => day.date)).toEqual(['2026-12-08', '2026-12-01'])
  })

  it('returns an empty list when no day was computed yet', async () => {
    mockFindDailyStats([])

    const response = await requestStats()

    expect(response.status).toBe(200)
    expect(adminStatsGetResponseSchema.parse(await response.json())).toEqual({ items: [] })
  })

  it.each([
    ['zero', '0', `days must be at least ${String(ADMIN_STATS_MIN_DAYS)}`],
    [
      'above the maximum',
      String(ADMIN_STATS_MAX_DAYS + 1),
      `days must be at most ${String(ADMIN_STATS_MAX_DAYS)}`,
    ],
    ['not an integer', '2.5', 'days must be an integer'],
  ])('returns 422 when days is %s', async (_label, days, message) => {
    const response = await requestStats(`?days=${days}`)

    const body = (await response.json()) as {
      code: string
      metadata: { issues: { path: string; message: string }[] }
    }
    expect(response.status).toBe(422)
    expect(body.code).toBe('UNPROCESSABLE_ENTITY')
    expect(body.metadata.issues[0]?.message).toBe(message)
    expect(vi.mocked(db.select)).not.toHaveBeenCalled()
  })

  it('returns 422 when days is not a number', async () => {
    const response = await requestStats('?days=week')

    expect(response.status).toBe(422)
  })

  it('returns 500 when the query fails', async () => {
    const chain = {
      from: vi.fn(),
      where: vi.fn(),
      orderBy: vi.fn().mockRejectedValueOnce(new Error('DB down')),
    }
    chain.from.mockReturnValue(chain)
    chain.where.mockReturnValue(chain)
    vi.mocked(db.select).mockReturnValueOnce(chain as never)

    const response = await requestStats()

    expect(response.status).toBe(500)
  })

  it('returns 403 when the user is not an admin', async () => {
    const token = await generateTestToken(NON_ADMIN_USER.id)
    mockNonAdminAuth()

    const response = await apiRequest('/v1/admin/stats', { token })

    expect(response.status).toBe(403)
  })

  it('returns 401 without an authorization header', async () => {
    const response = await apiRequest('/v1/admin/stats')

    expect(response.status).toBe(401)
  })
})
