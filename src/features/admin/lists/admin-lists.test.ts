import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { Mock } from 'vitest'
import type { SQL } from 'drizzle-orm'
import { getTableConfig, PgDialect } from 'drizzle-orm/pg-core'
import type { Locale } from '@keimelion/sdk/enums'
import { db } from '../../../db/client.js'
import { apiMultipartRequest, apiRequest } from '../../../shared/test/api-request.js'
import { generateTestToken, makeAccessTokenEntry } from '../../../shared/test/auth.js'
import { makeAdminUser } from '../../../shared/test/fixtures/users.js'
import { logger } from '../../../shared/utils/logger.js'
import type { Image } from '../../../db/entities/images/images.schema.js'
import { lists } from '../../../db/entities/lists/lists.schema.js'
import {
  adminListsGetResponseSchema,
  adminListsListResponseSchema,
  adminListsUpdateResponseSchema,
} from '@keimelion/sdk/schemas'

const { mockProcessImage } = vi.hoisted(() => ({ mockProcessImage: vi.fn() }))

vi.mock('../../uploads/image.pipeline.js', () => ({ processImage: mockProcessImage }))
vi.mock('../../../shared/utils/logger.js', () => ({
  logger: {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  },
}))

// This suite asserts on `displayCurrency: 'USD'` as the admin's default — override
// `defaultCurrencyCode` on every variant so the fixture change does not alter behaviour.
const ADMIN_USER = makeAdminUser({ defaultCurrencyCode: 'USD' })

const NON_ADMIN_USER = makeAdminUser({
  id: '00000000-0000-0000-0000-000000000002',
  email: 'user@example.com',
  role: 'user',
  defaultCurrencyCode: 'USD',
})

const MODERATOR_USER = makeAdminUser({
  id: '00000000-0000-0000-0000-000000000003',
  email: 'moderator@example.com',
  role: 'moderator',
  defaultCurrencyCode: 'USD',
})

const OWNER_USER = makeAdminUser({
  id: '00000000-0000-0000-0000-000000000004',
  email: 'owner@example.com',
  username: 'owneruser',
  role: 'user',
  defaultCurrencyCode: 'USD',
})

const LIST_ROW = {
  id: '00000000-0000-0000-0000-000000000010',
  occasionTypeId: null,
  eventDate: null,
  title: 'Birthday wishlist',
  slug: 'birthday-list-abc123',
  description: 'Things I want',
  visibility: 'public' as const,
  isInspiration: false,
  coverImageId: null,
  coverImage: null,
  personalNote: null,
  language: null,
  createdAt: new Date('2024-01-01'),
  updatedAt: new Date('2024-01-01'),
}

const COVER_ROW: Image = {
  id: '00000000-0000-0000-0000-0000000000d2',
  hash: 'cover-hash',
  fileKey: 'cover-key',
  mime: 'image/webp',
  sizeBytes: 2048,
  width: 1200,
  height: 800,
  uploadedBy: ADMIN_USER.id,
  createdAt: new Date('2024-01-01'),
  updatedAt: new Date('2024-01-01'),
}

const ACCESS_TOKEN_ENTRY = makeAccessTokenEntry(ADMIN_USER.id)

function mockAdminAuth(user: typeof ADMIN_USER = ADMIN_USER): void {
  vi.mocked(db.query.accessTokens.findFirst).mockResolvedValue(ACCESS_TOKEN_ENTRY)
  vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(user)
}

function mockNonAdminAuth(): void {
  vi.mocked(db.query.accessTokens.findFirst).mockResolvedValue(
    makeAccessTokenEntry(NON_ADMIN_USER.id),
  )
  vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(NON_ADMIN_USER)
}

function mockModeratorAuth(): void {
  vi.mocked(db.query.accessTokens.findFirst).mockResolvedValue(
    makeAccessTokenEntry(MODERATOR_USER.id),
  )
  vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(MODERATOR_USER)
}

function mockFindListById(row: unknown): void {
  vi.mocked(db.query.lists.findFirst).mockResolvedValueOnce(row as never)
}

function mockDeleteList(returnRow: unknown): void {
  vi.mocked(db.delete).mockReturnValueOnce({
    where: vi.fn().mockReturnValueOnce({
      returning: vi.fn().mockResolvedValueOnce(returnRow === undefined ? [] : [returnRow]),
    }),
  } as never)
}

function mockFindListByIdWithOwner(row: unknown, owner: unknown): void {
  const rowOut =
    row === undefined || row === null
      ? undefined
      : { ...row, listUsers: buildCollaborators(owner), listTags: [] }
  vi.mocked(db.query.lists.findFirst).mockResolvedValueOnce(rowOut as never)
}

function rowWithOwner(row: object, owner: unknown): object {
  return { ...row, listUsers: buildCollaborators(owner), listTags: [] }
}

function buildCollaborators(owner: unknown): { userId: string; role: 'owner'; user: unknown }[] {
  if (owner === null) return []
  return [{ userId: (owner as { id: string }).id, role: 'owner', user: owner }]
}

function mockCountChain(total: number): void {
  const chain = {
    from: vi.fn().mockReturnThis(),
    where: vi.fn().mockResolvedValueOnce([{ count: total }]),
  }
  vi.mocked(db.select).mockReturnValueOnce(chain as never)
}

function mockOwnerListIdsChain(listIds: string[]): void {
  const chain = {
    from: vi.fn().mockReturnThis(),
    where: vi.fn().mockResolvedValueOnce(listIds.map((listId) => ({ listId }))),
  }
  vi.mocked(db.select).mockReturnValueOnce(chain as never)
}

interface AggregateRawRow {
  list_id: string
  item_count: number
  total_estimated_price: string | null
}

function mockListAggregatesEmpty(): void {
  vi.mocked(db.execute).mockResolvedValueOnce([] as never)
}

function mockListAggregates(rows: AggregateRawRow[]): void {
  vi.mocked(db.execute).mockResolvedValueOnce(rows as never)
}

function mockUpdateList(returnRow: unknown): Mock {
  const set = vi.fn().mockReturnValueOnce({
    where: vi.fn().mockReturnValueOnce({
      returning: vi.fn().mockResolvedValueOnce([returnRow]),
    }),
  })
  vi.mocked(db.update).mockReturnValueOnce({ set } as never)
  return set
}

describe('GET /v1/admin/lists', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(db.query.accessTokens.findFirst).mockResolvedValue(ACCESS_TOKEN_ENTRY)
    vi.mocked(db.execute).mockResolvedValue([] as never)
  })

  it('returns 200 with paginated lists including owner', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()

    vi.mocked(db.query.lists.findMany).mockResolvedValueOnce([
      rowWithOwner(LIST_ROW, OWNER_USER),
    ] as never)
    mockCountChain(1)

    const response = await apiRequest('/v1/admin/lists', { token })

    const body = (await response.json()) as {
      items: { id: string; owner: { id: string } | null }[]
      pagination: { total: number }
    }
    adminListsListResponseSchema.parse(body)
    expect(response.status).toBe(200)
    expect(body.items).toHaveLength(1)
    expect(body.pagination.total).toBe(1)
    expect(body.items[0]?.owner?.id).toBe(OWNER_USER.id)
  })

  it('returns itemCount=0 and null totalEstimatedPrice when the list has no items', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()

    vi.mocked(db.query.lists.findMany).mockResolvedValueOnce([
      rowWithOwner(LIST_ROW, OWNER_USER),
    ] as never)
    mockCountChain(1)
    mockListAggregatesEmpty()

    const response = await apiRequest('/v1/admin/lists', { token })

    const body = (await response.json()) as {
      items: { itemCount: number; totalEstimatedPrice: string | null; displayCurrency: string }[]
    }
    expect(response.status).toBe(200)
    expect(body.items[0]?.itemCount).toBe(0)
    expect(body.items[0]?.totalEstimatedPrice).toBeNull()
    expect(body.items[0]?.displayCurrency).toBe('USD')
  })

  it('returns itemCount>0 and null totalEstimatedPrice when items exist but none have priced sources', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()

    vi.mocked(db.query.lists.findMany).mockResolvedValueOnce([
      rowWithOwner(LIST_ROW, OWNER_USER),
    ] as never)
    mockCountChain(1)
    mockListAggregates([{ list_id: LIST_ROW.id, item_count: 3, total_estimated_price: null }])

    const response = await apiRequest('/v1/admin/lists', { token })

    const body = (await response.json()) as {
      items: { itemCount: number; totalEstimatedPrice: string | null; displayCurrency: string }[]
    }
    expect(response.status).toBe(200)
    expect(body.items[0]?.itemCount).toBe(3)
    expect(body.items[0]?.totalEstimatedPrice).toBeNull()
    expect(body.items[0]?.displayCurrency).toBe('USD')
  })

  it('returns totalEstimatedPrice as a USD scalar when ?currency is omitted', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()

    vi.mocked(db.query.lists.findMany).mockResolvedValueOnce([
      rowWithOwner(LIST_ROW, OWNER_USER),
    ] as never)
    mockCountChain(1)
    mockListAggregates([{ list_id: LIST_ROW.id, item_count: 2, total_estimated_price: '36.30' }])

    const response = await apiRequest('/v1/admin/lists', { token })

    const body = (await response.json()) as {
      items: { itemCount: number; totalEstimatedPrice: string | null; displayCurrency: string }[]
    }
    expect(response.status).toBe(200)
    expect(body.items[0]?.itemCount).toBe(2)
    expect(body.items[0]?.totalEstimatedPrice).toBe('36.30')
    expect(body.items[0]?.displayCurrency).toBe('USD')
  })

  it('echoes the requested displayCurrency and returns a single scalar total', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()

    vi.mocked(db.query.lists.findMany).mockResolvedValueOnce([
      rowWithOwner(LIST_ROW, OWNER_USER),
    ] as never)
    mockCountChain(1)
    mockListAggregates([{ list_id: LIST_ROW.id, item_count: 1, total_estimated_price: '13.80' }])

    const response = await apiRequest('/v1/admin/lists?currency=EUR', { token })

    const body = (await response.json()) as {
      items: { totalEstimatedPrice: string | null; displayCurrency: string }[]
    }
    expect(response.status).toBe(200)
    expect(body.items[0]?.totalEstimatedPrice).toBe('13.80')
    expect(body.items[0]?.displayCurrency).toBe('EUR')
  })

  it('falls back to the caller default_currency_code when ?currency is omitted', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth({ ...ADMIN_USER, defaultCurrencyCode: 'EUR' })

    vi.mocked(db.query.lists.findMany).mockResolvedValueOnce([
      rowWithOwner(LIST_ROW, OWNER_USER),
    ] as never)
    mockCountChain(1)
    mockListAggregates([{ list_id: LIST_ROW.id, item_count: 1, total_estimated_price: '13.80' }])

    const response = await apiRequest('/v1/admin/lists', { token })

    const body = (await response.json()) as {
      items: { totalEstimatedPrice: string | null; displayCurrency: string }[]
    }
    expect(response.status).toBe(200)
    expect(body.items[0]?.totalEstimatedPrice).toBe('13.80')
    expect(body.items[0]?.displayCurrency).toBe('EUR')
  })

  it('honours an explicit ?currency override even when the caller has a different default', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth({ ...ADMIN_USER, defaultCurrencyCode: 'EUR' })

    vi.mocked(db.query.lists.findMany).mockResolvedValueOnce([
      rowWithOwner(LIST_ROW, OWNER_USER),
    ] as never)
    mockCountChain(1)
    mockListAggregates([{ list_id: LIST_ROW.id, item_count: 1, total_estimated_price: '20.00' }])

    const response = await apiRequest('/v1/admin/lists?currency=GBP', { token })

    const body = (await response.json()) as {
      items: { displayCurrency: string }[]
    }
    expect(response.status).toBe(200)
    expect(body.items[0]?.displayCurrency).toBe('GBP')
  })

  it('returns 422 when ?currency is unsupported', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()

    const response = await apiRequest('/v1/admin/lists?currency=XYZ', { token })
    expect(response.status).toBe(422)
  })

  it('returns owner=null when the owner user is soft-deleted (collaborator FK set null)', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()

    vi.mocked(db.query.lists.findMany).mockResolvedValueOnce([
      rowWithOwner(LIST_ROW, null),
    ] as never)
    mockCountChain(1)

    const response = await apiRequest('/v1/admin/lists', { token })

    const body = (await response.json()) as { items: { owner: null }[] }
    expect(response.status).toBe(200)
    expect(body.items[0]?.owner).toBeNull()
  })

  it('returns empty list when no lists exist', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()

    vi.mocked(db.query.lists.findMany).mockResolvedValueOnce([] as never)
    mockCountChain(0)

    const response = await apiRequest('/v1/admin/lists', { token })

    const body = (await response.json()) as { items: unknown[]; pagination: { total: number } }
    expect(response.status).toBe(200)
    expect(body.items).toHaveLength(0)
    expect(body.pagination.total).toBe(0)
  })

  it('sorts by title:asc', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()

    vi.mocked(db.query.lists.findMany).mockResolvedValueOnce([
      rowWithOwner(LIST_ROW, OWNER_USER),
    ] as never)
    mockCountChain(1)

    const response = await apiRequest('/v1/admin/lists?sort=title:asc', { token })
    expect(response.status).toBe(200)
  })

  it('returns 422 when sort field is invalid', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()

    const response = await apiRequest('/v1/admin/lists?sort=unknown:asc', { token })
    expect(response.status).toBe(422)
  })

  it('filters by id[eq]', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()

    vi.mocked(db.query.lists.findMany).mockResolvedValueOnce([
      rowWithOwner(LIST_ROW, OWNER_USER),
    ] as never)
    mockCountChain(1)

    const response = await apiRequest(`/v1/admin/lists?id%5Beq%5D=${LIST_ROW.id}`, { token })
    expect(response.status).toBe(200)
    const body = (await response.json()) as { items: { id: string }[] }
    expect(body.items[0]?.id).toBe(LIST_ROW.id)
  })

  it('filters by title[ilike]', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()

    vi.mocked(db.query.lists.findMany).mockResolvedValueOnce([
      rowWithOwner(LIST_ROW, OWNER_USER),
    ] as never)
    mockCountChain(1)

    const response = await apiRequest('/v1/admin/lists?title%5Bilike%5D=birthday', { token })
    expect(response.status).toBe(200)
  })

  describe('inspiration and language filters', () => {
    async function listWithFilter(query: string): Promise<Response> {
      const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
      mockAdminAuth()
      vi.mocked(db.query.lists.findMany).mockResolvedValueOnce([
        rowWithOwner(LIST_ROW, OWNER_USER),
      ] as never)
      mockCountChain(1)
      return apiRequest(`/v1/admin/lists?${query}`, { token })
    }

    function renderedListsWhere(): { sql: string; params: unknown[] } {
      const query = vi.mocked(db.query.lists.findMany).mock.calls[0]?.[0] as { where: SQL }
      const { sql, params } = new PgDialect().sqlToQuery(query.where)
      return { sql, params }
    }

    it.each([
      ['true', true],
      ['false', false],
    ])(
      'filters on the stored isInspiration column with isInspiration[eq]=%s',
      async (raw, value) => {
        const response = await listWithFilter(`isInspiration%5Beq%5D=${raw}`)

        expect(response.status).toBe(200)
        adminListsListResponseSchema.parse(await response.json())
        expect(renderedListsWhere()).toEqual({
          sql: '"lists"."is_inspiration" = $1',
          params: [value],
        })
      },
    )

    it('filters on the list language with language[eq]', async () => {
      const response = await listWithFilter('language%5Beq%5D=en')

      expect(response.status).toBe(200)
      expect(renderedListsWhere()).toEqual({ sql: '"lists"."language" = $1', params: ['en'] })
    })

    it('combines both filters', async () => {
      const response = await listWithFilter('isInspiration%5Beq%5D=true&language%5Beq%5D=fr')

      expect(response.status).toBe(200)
      expect(renderedListsWhere()).toEqual({
        sql: '("lists"."is_inspiration" = $1 and "lists"."language" = $2)',
        params: [true, 'fr'],
      })
    })

    it.each([
      'isInspiration%5Beq%5D=yes',
      'isInspiration%5Beq%5D=TRUE',
      'isInspiration%5Beq%5D=1',
      'isInspiration%5BisNull%5D=true',
      'language%5Beq%5D=de',
      'language%5BisNull%5D=true',
    ])('returns 422 for an invalid value or operator (%s)', async (query) => {
      const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
      mockAdminAuth()

      const response = await apiRequest(`/v1/admin/lists?${query}`, { token })

      expect(response.status).toBe(422)
      expect(vi.mocked(db.query.lists.findMany)).not.toHaveBeenCalled()
    })
  })

  it.each(['listStatus%5Beq%5D=active', 'deletedAt%5BisNull%5D=false'])(
    'returns 422 for the removed list status and deletion filters (%s)',
    async (filter) => {
      const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
      mockAdminAuth()

      const response = await apiRequest(`/v1/admin/lists?${filter}`, { token })

      expect(response.status).toBe(422)
      expect(vi.mocked(db.query.lists.findMany)).not.toHaveBeenCalled()
    },
  )

  it('filters by ownerUserId and returns only matching lists', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()

    mockOwnerListIdsChain([LIST_ROW.id])
    vi.mocked(db.query.lists.findMany).mockResolvedValueOnce([
      rowWithOwner(LIST_ROW, OWNER_USER),
    ] as never)
    mockCountChain(1)

    const response = await apiRequest(`/v1/admin/lists?ownerUserId=${OWNER_USER.id}`, { token })

    const body = (await response.json()) as { items: { id: string }[] }
    expect(response.status).toBe(200)
    expect(body.items).toHaveLength(1)
    expect(body.items[0]?.id).toBe(LIST_ROW.id)
  })

  it('returns empty result when ownerUserId matches no lists (pre-query short-circuit)', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()

    mockOwnerListIdsChain([])

    const response = await apiRequest(`/v1/admin/lists?ownerUserId=${OWNER_USER.id}`, { token })

    const body = (await response.json()) as { items: unknown[]; pagination: { total: number } }
    expect(response.status).toBe(200)
    expect(body.items).toHaveLength(0)
    expect(body.pagination.total).toBe(0)
    expect(vi.mocked(db.query.lists.findMany)).not.toHaveBeenCalled()
  })

  it('returns 422 when ownerUserId is not a UUID', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()

    const response = await apiRequest('/v1/admin/lists?ownerUserId=not-a-uuid', { token })
    expect(response.status).toBe(422)
  })

  it('returns 403 when caller is a moderator (admin only, not moderator)', async () => {
    const token = await generateTestToken(MODERATOR_USER.id, { role: 'moderator' })
    mockModeratorAuth()

    const response = await apiRequest('/v1/admin/lists', { token })
    expect(response.status).toBe(403)
  })

  it('returns 403 when user is not admin', async () => {
    const token = await generateTestToken(NON_ADMIN_USER.id)
    mockNonAdminAuth()

    const response = await apiRequest('/v1/admin/lists', { token })
    expect(response.status).toBe(403)
  })

  it('returns 401 when no token is provided', async () => {
    const response = await apiRequest('/v1/admin/lists')
    expect(response.status).toBe(401)
  })
})

describe('GET /v1/admin/lists/:id', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(db.query.accessTokens.findFirst).mockResolvedValue(ACCESS_TOKEN_ENTRY)
    vi.mocked(db.execute).mockResolvedValue([] as never)
  })

  it('returns 200 with list and owner', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()
    mockFindListByIdWithOwner(LIST_ROW, OWNER_USER)

    const response = await apiRequest(`/v1/admin/lists/${LIST_ROW.id}`, { token })

    const body = (await response.json()) as { list: { title: string; owner: { id: string } } }
    adminListsGetResponseSchema.parse(body)
    expect(response.status).toBe(200)
    expect(body.list.title).toBe(LIST_ROW.title)
    expect(body.list.owner.id).toBe(OWNER_USER.id)
    expect(body.list).not.toHaveProperty('listStatus')
    expect(body.list).not.toHaveProperty('deletedAt')
  })

  it('exposes the list language, null when unset', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()
    mockFindListByIdWithOwner({ ...LIST_ROW, language: 'en' }, OWNER_USER)
    const withLanguage = await apiRequest(`/v1/admin/lists/${LIST_ROW.id}`, { token })

    mockAdminAuth()
    mockFindListByIdWithOwner(LIST_ROW, OWNER_USER)
    const withoutLanguage = await apiRequest(`/v1/admin/lists/${LIST_ROW.id}`, { token })

    expect(adminListsGetResponseSchema.parse(await withLanguage.json()).list.language).toBe('en')
    expect(adminListsGetResponseSchema.parse(await withoutLanguage.json()).list.language).toBeNull()
  })

  it('returns the list eventDate', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()
    mockFindListByIdWithOwner({ ...LIST_ROW, eventDate: '2026-12-25' }, OWNER_USER)

    const response = await apiRequest(`/v1/admin/lists/${LIST_ROW.id}`, { token })

    expect(response.status).toBe(200)
    const body = adminListsGetResponseSchema.parse(await response.json())
    expect(body.list.eventDate).toBe('2026-12-25')
  })

  it('returns itemCount and a USD scalar totalEstimatedPrice by default', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()
    mockFindListByIdWithOwner(LIST_ROW, OWNER_USER)
    mockListAggregates([{ list_id: LIST_ROW.id, item_count: 4, total_estimated_price: '129.95' }])

    const response = await apiRequest(`/v1/admin/lists/${LIST_ROW.id}`, { token })

    const body = (await response.json()) as {
      list: { itemCount: number; totalEstimatedPrice: string | null; displayCurrency: string }
    }
    expect(response.status).toBe(200)
    expect(body.list.itemCount).toBe(4)
    expect(body.list.totalEstimatedPrice).toBe('129.95')
    expect(body.list.displayCurrency).toBe('USD')
  })

  it('echoes the requested displayCurrency and returns a single scalar total', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()
    mockFindListByIdWithOwner(LIST_ROW, OWNER_USER)
    mockListAggregates([{ list_id: LIST_ROW.id, item_count: 3, total_estimated_price: '45.00' }])

    const response = await apiRequest(`/v1/admin/lists/${LIST_ROW.id}?currency=EUR`, { token })

    const body = (await response.json()) as {
      list: { itemCount: number; totalEstimatedPrice: string | null; displayCurrency: string }
    }
    expect(response.status).toBe(200)
    expect(body.list.itemCount).toBe(3)
    expect(body.list.totalEstimatedPrice).toBe('45.00')
    expect(body.list.displayCurrency).toBe('EUR')
  })

  it('defaults itemCount=0 and null totalEstimatedPrice when the list has no items', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()
    mockFindListByIdWithOwner(LIST_ROW, OWNER_USER)
    mockListAggregatesEmpty()

    const response = await apiRequest(`/v1/admin/lists/${LIST_ROW.id}`, { token })

    const body = (await response.json()) as {
      list: { itemCount: number; totalEstimatedPrice: string | null; displayCurrency: string }
    }
    expect(response.status).toBe(200)
    expect(body.list.itemCount).toBe(0)
    expect(body.list.totalEstimatedPrice).toBeNull()
    expect(body.list.displayCurrency).toBe('USD')
  })

  it('returns 422 when ?currency is unsupported', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()

    const response = await apiRequest(`/v1/admin/lists/${LIST_ROW.id}?currency=XYZ`, { token })
    expect(response.status).toBe(422)
  })

  it('returns 404 when list does not exist', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()
    mockFindListById(undefined)

    const response = await apiRequest(`/v1/admin/lists/${LIST_ROW.id}`, { token })
    expect(response.status).toBe(404)
  })

  it('returns 422 when id is not a UUID', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()

    const response = await apiRequest('/v1/admin/lists/not-a-uuid', { token })
    expect(response.status).toBe(422)
  })

  it('returns 403 when user is not admin', async () => {
    const token = await generateTestToken(NON_ADMIN_USER.id)
    mockNonAdminAuth()

    const response = await apiRequest(`/v1/admin/lists/${LIST_ROW.id}`, { token })
    expect(response.status).toBe(403)
  })

  it('returns 401 when no token is provided', async () => {
    const response = await apiRequest(`/v1/admin/lists/${LIST_ROW.id}`)
    expect(response.status).toBe(401)
  })
})

describe('PATCH /v1/admin/lists/:id', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(db.query.accessTokens.findFirst).mockResolvedValue(ACCESS_TOKEN_ENTRY)
    vi.mocked(db.execute).mockResolvedValue([] as never)
  })

  it('returns 200 with updated list when patching title', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()
    mockFindListByIdWithOwner(LIST_ROW, OWNER_USER)
    mockUpdateList({ ...LIST_ROW, title: 'Updated title' })

    const response = await apiRequest(`/v1/admin/lists/${LIST_ROW.id}`, {
      method: 'PATCH',
      token,
      body: { title: 'Updated title' },
    })

    const body = (await response.json()) as { list: { title: string } }
    adminListsUpdateResponseSchema.parse(body)
    expect(response.status).toBe(200)
    expect(body.list.title).toBe('Updated title')
  })

  it('logs with title/description redacted and only change keys recorded', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()
    mockFindListByIdWithOwner(LIST_ROW, OWNER_USER)
    mockUpdateList({ ...LIST_ROW, title: 'New title', description: 'New description' })

    await apiRequest(`/v1/admin/lists/${LIST_ROW.id}`, {
      method: 'PATCH',
      token,
      body: { title: 'New title', description: 'New description' },
    })

    expect(vi.mocked(logger.info)).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'admin_update_list',
        listId: LIST_ROW.id,
        changes: {
          title: { from: '<redacted>', to: '<redacted>' },
          description: { from: '<redacted>', to: '<redacted>' },
        },
      }),
    )
  })

  it('sets eventDate and redacts its value in the audit log', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()
    mockFindListByIdWithOwner(LIST_ROW, OWNER_USER)
    const set = mockUpdateList({ ...LIST_ROW, eventDate: '2026-12-25' })

    const response = await apiRequest(`/v1/admin/lists/${LIST_ROW.id}`, {
      method: 'PATCH',
      token,
      body: { eventDate: '2026-12-25' },
    })

    expect(response.status).toBe(200)
    const body = adminListsUpdateResponseSchema.parse(await response.json())
    expect(body.list.eventDate).toBe('2026-12-25')
    expect(set).toHaveBeenCalledWith({ eventDate: '2026-12-25' })
    expect(vi.mocked(logger.info)).toHaveBeenCalledWith(
      expect.objectContaining({
        changes: { eventDate: { from: '<redacted>', to: '<redacted>' } },
      }),
    )
  })

  it('clears eventDate when null is sent', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()
    mockFindListByIdWithOwner({ ...LIST_ROW, eventDate: '2026-12-25' }, OWNER_USER)
    const set = mockUpdateList(LIST_ROW)

    const response = await apiRequest(`/v1/admin/lists/${LIST_ROW.id}`, {
      method: 'PATCH',
      token,
      body: { eventDate: null },
    })

    expect(response.status).toBe(200)
    const body = adminListsUpdateResponseSchema.parse(await response.json())
    expect(body.list.eventDate).toBeNull()
    expect(set).toHaveBeenCalledWith({ eventDate: null })
  })

  it.each(['2026-02-30', '1999-12-31', '2101-01-01'])(
    'returns 422 when eventDate is %s',
    async (eventDate) => {
      const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
      mockAdminAuth()

      const response = await apiRequest(`/v1/admin/lists/${LIST_ROW.id}`, {
        method: 'PATCH',
        token,
        body: { eventDate },
      })

      expect(response.status).toBe(422)
      expect(db.update).not.toHaveBeenCalled()
    },
  )

  it('returns 422 when body is empty (no fields)', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()
    mockFindListByIdWithOwner(LIST_ROW, OWNER_USER)

    const response = await apiRequest(`/v1/admin/lists/${LIST_ROW.id}`, {
      method: 'PATCH',
      token,
      body: {},
    })

    expect(response.status).toBe(422)
  })

  it('returns 422 when unknown field is provided (strict schema)', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()

    const response = await apiRequest(`/v1/admin/lists/${LIST_ROW.id}`, {
      method: 'PATCH',
      token,
      body: { unknownField: 'value' },
    })

    expect(response.status).toBe(422)
  })

  it.each(['active', 'deleted'])(
    'returns 422 when the removed listStatus field is sent (%s)',
    async (listStatus) => {
      const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
      mockAdminAuth()

      const response = await apiRequest(`/v1/admin/lists/${LIST_ROW.id}`, {
        method: 'PATCH',
        token,
        body: { listStatus },
      })

      expect(response.status).toBe(422)
    },
  )

  it('returns 422 when title is empty', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()

    const response = await apiRequest(`/v1/admin/lists/${LIST_ROW.id}`, {
      method: 'PATCH',
      token,
      body: { title: '' },
    })

    expect(response.status).toBe(422)
  })

  it('returns 422 when occasionTypeId does not exist (FK violation surfaced as friendly error)', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()
    mockFindListByIdWithOwner(LIST_ROW, OWNER_USER)
    vi.mocked(db.update).mockReturnValueOnce({
      set: vi.fn().mockReturnValueOnce({
        where: vi.fn().mockReturnValueOnce({
          returning: vi.fn().mockRejectedValueOnce({ code: '23503' }),
        }),
      }),
    } as never)

    const response = await apiRequest(`/v1/admin/lists/${LIST_ROW.id}`, {
      method: 'PATCH',
      token,
      body: { occasionTypeId: '00000000-0000-0000-0000-000000000099' },
    })

    expect(response.status).toBe(422)
  })

  it('returns 404 when list does not exist', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()
    mockFindListByIdWithOwner(undefined, OWNER_USER)

    const response = await apiRequest(`/v1/admin/lists/${LIST_ROW.id}`, {
      method: 'PATCH',
      token,
      body: { title: 'Updated' },
    })

    expect(response.status).toBe(404)
  })

  it('returns 422 when id is not a UUID', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()

    const response = await apiRequest('/v1/admin/lists/not-a-uuid', {
      method: 'PATCH',
      token,
      body: { title: 'Test' },
    })

    expect(response.status).toBe(422)
  })

  it('returns 403 when user is not admin', async () => {
    const token = await generateTestToken(NON_ADMIN_USER.id)
    mockNonAdminAuth()

    const response = await apiRequest(`/v1/admin/lists/${LIST_ROW.id}`, {
      method: 'PATCH',
      token,
      body: { title: 'Test' },
    })

    expect(response.status).toBe(403)
  })

  it('returns 401 when no token is provided', async () => {
    const response = await apiRequest(`/v1/admin/lists/${LIST_ROW.id}`, {
      method: 'PATCH',
      body: { title: 'Test' },
    })

    expect(response.status).toBe(401)
  })

  it('replaces tags and refetches hydrated list when tags are provided', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()
    mockFindListByIdWithOwner(LIST_ROW, OWNER_USER)
    vi.mocked(db.query.tags.findMany).mockResolvedValueOnce([TAG_GAMING_ROW] as never)
    vi.mocked(db.query.lists.findFirst).mockResolvedValueOnce({
      ...LIST_ROW,
      listUsers: [{ userId: OWNER_USER.id, role: 'owner' as const, user: OWNER_USER }],
      listTags: [listTagLink(TAG_GAMING_ROW)],
    } as never)

    const response = await apiRequest(`/v1/admin/lists/${LIST_ROW.id}`, {
      method: 'PATCH',
      token,
      body: { tags: ['Gaming'] },
    })

    const body = (await response.json()) as { list: { tags: { slug: string }[] } }
    expect(response.status).toBe(200)
    expect(body.list.tags.map((tag) => tag.slug)).toEqual(['gaming'])
  })

  it('returns 422 TAG_INVALID_NAME when a tag name normalizes to an empty slug', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()
    mockFindListByIdWithOwner(LIST_ROW, OWNER_USER)

    const response = await apiRequest(`/v1/admin/lists/${LIST_ROW.id}`, {
      method: 'PATCH',
      token,
      body: { tags: ['!!!'] },
    })

    const body = (await response.json()) as { code: string }
    expect(response.status).toBe(422)
    expect(body.code).toBe('TAG_INVALID_NAME')
  })

  describe('inspiration and personal note', () => {
    const CREATOR_OWNER = { ...OWNER_USER, role: 'creator' as const }

    function mockListOwnerRole(
      role: 'creator' | 'user' | 'admin',
      locale: Locale | null = 'fr',
    ): Mock {
      const lock = vi.fn(() => Promise.resolve([{ role, locale }]))
      const chain = { from: vi.fn(), innerJoin: vi.fn(), where: vi.fn(), for: lock }
      chain.from.mockReturnValue(chain)
      chain.innerJoin.mockReturnValue(chain)
      chain.where.mockReturnValue(chain)
      vi.mocked(db.select).mockReturnValueOnce(chain as never)
      return lock
    }

    function mockLanguageCopy(): { set: Mock; where: Mock } {
      const where = vi.fn().mockResolvedValueOnce(undefined)
      const set = vi.fn().mockReturnValueOnce({ where })
      vi.mocked(db.update).mockReturnValueOnce({ set } as never)
      return { set, where }
    }

    function toSqlText(condition: unknown): string {
      return new PgDialect().sqlToQuery(condition as SQL).sql
    }

    function mockListReservation(hasReservation: boolean): void {
      vi.mocked(db.query.reservations.findFirst).mockResolvedValueOnce(
        (hasReservation ? { id: '00000000-0000-0000-0000-000000000090' } : undefined) as never,
      )
    }

    async function patchList(body: object): Promise<Response> {
      const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
      mockAdminAuth()
      return apiRequest(`/v1/admin/lists/${LIST_ROW.id}`, { method: 'PATCH', token, body })
    }

    it('publishes a creator list without reservations to inspiration', async () => {
      mockFindListByIdWithOwner(LIST_ROW, CREATOR_OWNER)
      mockListOwnerRole('creator')
      mockListReservation(false)
      mockLanguageCopy()
      const set = mockUpdateList({ ...LIST_ROW, isInspiration: true, language: 'fr' })

      const response = await patchList({ isInspiration: true })

      expect(response.status).toBe(200)
      const body = adminListsUpdateResponseSchema.parse(await response.json())
      expect(body.list.isInspiration).toBe(true)
      expect(set).toHaveBeenCalledWith({ isInspiration: true })
      expect(vi.mocked(logger.info)).toHaveBeenCalledWith(
        expect.objectContaining({ changes: { isInspiration: { from: false, to: true } } }),
      )
    })

    it.each(['user', 'admin'] as const)(
      'returns 422 INSPIRATION_CREATOR_ONLY when the owner is a %s',
      async (role) => {
        mockFindListByIdWithOwner(LIST_ROW, OWNER_USER)
        mockListOwnerRole(role)

        const response = await patchList({ isInspiration: true, title: 'Renamed' })

        const body = (await response.json()) as { code: string }
        expect(response.status).toBe(422)
        expect(body.code).toBe('INSPIRATION_CREATOR_ONLY')
        expect(db.update).not.toHaveBeenCalled()
      },
    )

    it('returns 409 INSPIRATION_LIST_HAS_RESERVATIONS and changes nothing when the list has reservations', async () => {
      mockFindListByIdWithOwner(LIST_ROW, CREATOR_OWNER)
      mockListOwnerRole('creator')
      mockListReservation(true)

      const response = await patchList({ isInspiration: true, tags: ['Gaming'] })

      const body = (await response.json()) as { code: string }
      expect(response.status).toBe(409)
      expect(body.code).toBe('INSPIRATION_LIST_HAS_RESERVATIONS')
      expect(db.update).not.toHaveBeenCalled()
      expect(db.insert).not.toHaveBeenCalled()
      expect(db.delete).not.toHaveBeenCalled()
    })

    it('locks the owner row while reading its role, inside the write transaction', async () => {
      mockFindListByIdWithOwner(LIST_ROW, CREATOR_OWNER)
      const lock = mockListOwnerRole('creator')
      mockListReservation(true)

      await patchList({ isInspiration: true })

      const transactionOrder = vi.mocked(db.transaction).mock.invocationCallOrder[0] ?? 0
      const ownerOrder = lock.mock.invocationCallOrder[0] ?? Infinity
      expect(db.transaction).toHaveBeenCalledTimes(1)
      expect(ownerOrder).toBeGreaterThan(transactionOrder)
      expect(lock).toHaveBeenCalledWith('share', { of: expect.anything() as unknown })
    })

    it("copies the owner's account locale to a list without language when it is published", async () => {
      mockFindListByIdWithOwner(LIST_ROW, CREATOR_OWNER)
      mockListOwnerRole('creator', 'en')
      mockListReservation(false)
      const copy = mockLanguageCopy()
      const set = mockUpdateList({ ...LIST_ROW, isInspiration: true, language: 'en' })

      const response = await patchList({ isInspiration: true })

      expect(response.status).toBe(200)
      expect(adminListsUpdateResponseSchema.parse(await response.json()).list.language).toBe('en')
      expect(copy.set).toHaveBeenCalledWith({ language: 'en' })
      expect(toSqlText(copy.where.mock.calls[0]?.[0])).toBe(
        '("lists"."id" = $1 and "lists"."language" is null)',
      )
      expect(set).toHaveBeenCalledWith({ isInspiration: true })
      const copyOrder = copy.set.mock.invocationCallOrder[0] ?? Infinity
      const publishOrder = set.mock.invocationCallOrder[0] ?? 0
      expect(copyOrder).toBeLessThan(publishOrder)
    })

    it('falls back to fr, not the default locale, when the owner has no account locale', async () => {
      mockFindListByIdWithOwner(LIST_ROW, CREATOR_OWNER)
      mockListOwnerRole('creator', null)
      mockListReservation(false)
      const copy = mockLanguageCopy()
      mockUpdateList({ ...LIST_ROW, isInspiration: true, language: 'fr' })

      const response = await patchList({ isInspiration: true })

      expect(response.status).toBe(200)
      expect(copy.set).toHaveBeenCalledWith({ language: 'fr' })
    })

    it('saves the language sent with the publication instead of copying the owner locale', async () => {
      mockFindListByIdWithOwner(LIST_ROW, CREATOR_OWNER)
      mockListOwnerRole('creator', 'fr')
      mockListReservation(false)
      const set = mockUpdateList({ ...LIST_ROW, isInspiration: true, language: 'en' })

      const response = await patchList({ isInspiration: true, language: 'en' })

      expect(response.status).toBe(200)
      expect(adminListsUpdateResponseSchema.parse(await response.json()).list.language).toBe('en')
      expect(set).toHaveBeenCalledWith({ isInspiration: true, language: 'en' })
      expect(db.update).toHaveBeenCalledTimes(1)
    })

    it('lets an admin correct the language of a published list, logged as a change', async () => {
      const published = { ...LIST_ROW, isInspiration: true, language: 'fr' as const }
      mockFindListByIdWithOwner(published, CREATOR_OWNER)
      const set = mockUpdateList({ ...published, language: 'en' })

      const response = await patchList({ language: 'en' })

      expect(response.status).toBe(200)
      expect(adminListsUpdateResponseSchema.parse(await response.json()).list.language).toBe('en')
      expect(set).toHaveBeenCalledWith({ language: 'en' })
      expect(db.select).not.toHaveBeenCalled()
      expect(vi.mocked(logger.info)).toHaveBeenCalledWith(
        expect.objectContaining({ changes: { language: { from: 'fr', to: 'en' } } }),
      )
    })

    it('keeps the language when the list is unpublished', async () => {
      const published = { ...LIST_ROW, isInspiration: true, language: 'en' as const }
      mockFindListByIdWithOwner(published, CREATOR_OWNER)
      const set = mockUpdateList({ ...published, isInspiration: false })

      const response = await patchList({ isInspiration: false })

      const body = adminListsUpdateResponseSchema.parse(await response.json())
      expect(body.list).toMatchObject({ isInspiration: false, language: 'en' })
      expect(set).toHaveBeenCalledWith({ isInspiration: false })
      expect(db.update).toHaveBeenCalledTimes(1)
    })

    it('copies nothing when the list is refused for publication', async () => {
      mockFindListByIdWithOwner(LIST_ROW, OWNER_USER)
      mockListOwnerRole('user', 'en')

      const response = await patchList({ isInspiration: true })

      expect(response.status).toBe(422)
      expect(db.update).not.toHaveBeenCalled()
    })

    it.each([
      { case: 'an unsupported language', language: 'de' },
      { case: 'a null language', language: null },
    ])('returns 422 for $case', async ({ language }) => {
      const response = await patchList({ language })

      expect(response.status).toBe(422)
      expect(db.update).not.toHaveBeenCalled()
    })

    it('declares the database check: a published list always has a language', () => {
      const check = getTableConfig(lists).checks.find(
        (constraint) => constraint.name === 'lists_inspiration_language_check',
      )

      expect(check).toBeDefined()
      expect(toSqlText(check?.value)).toBe(
        '"lists"."is_inspiration" = false OR "lists"."language" IS NOT NULL',
      )
    })

    it('always accepts isInspiration false, whoever the owner is', async () => {
      mockFindListByIdWithOwner({ ...LIST_ROW, isInspiration: true }, OWNER_USER)
      const set = mockUpdateList(LIST_ROW)

      const response = await patchList({ isInspiration: false })

      expect(response.status).toBe(200)
      expect(adminListsUpdateResponseSchema.parse(await response.json()).list.isInspiration).toBe(
        false,
      )
      expect(set).toHaveBeenCalledWith({ isInspiration: false })
      expect(db.select).not.toHaveBeenCalled()
      expect(db.query.reservations.findFirst).not.toHaveBeenCalled()
    })

    it('sets a trimmed personal note, redacted in the audit log', async () => {
      mockFindListByIdWithOwner(LIST_ROW, OWNER_USER)
      const set = mockUpdateList({ ...LIST_ROW, personalNote: 'My picks' })

      const response = await patchList({ personalNote: '  My picks  ' })

      expect(response.status).toBe(200)
      const body = adminListsUpdateResponseSchema.parse(await response.json())
      expect(body.list.personalNote).toBe('My picks')
      expect(set).toHaveBeenCalledWith({ personalNote: 'My picks' })
      expect(vi.mocked(logger.info)).toHaveBeenCalledWith(
        expect.objectContaining({
          changes: { personalNote: { from: '<redacted>', to: '<redacted>' } },
        }),
      )
    })

    it('clears the personal note when a blank one is sent', async () => {
      mockFindListByIdWithOwner({ ...LIST_ROW, personalNote: 'Old' }, OWNER_USER)
      const set = mockUpdateList(LIST_ROW)

      const response = await patchList({ personalNote: '   ' })

      expect(response.status).toBe(200)
      expect(set).toHaveBeenCalledWith({ personalNote: null })
    })

    it('returns 422 when the personal note is longer than 240 characters', async () => {
      const response = await patchList({ personalNote: 'a'.repeat(241) })

      expect(response.status).toBe(422)
      expect(db.update).not.toHaveBeenCalled()
    })

    it('returns 403 when a moderator tries to publish a list', async () => {
      const token = await generateTestToken(MODERATOR_USER.id, { role: 'moderator' })
      mockModeratorAuth()

      const response = await apiRequest(`/v1/admin/lists/${LIST_ROW.id}`, {
        method: 'PATCH',
        token,
        body: { isInspiration: true },
      })

      expect(response.status).toBe(403)
      expect(db.update).not.toHaveBeenCalled()
    })
  })

  describe('cover image', () => {
    const OLD_COVER = { ...COVER_ROW, id: '00000000-0000-0000-0000-0000000000d1' }
    const WITH_COVER = { ...LIST_ROW, coverImageId: OLD_COVER.id, coverImage: OLD_COVER }

    function mockImageDelete(): Mock {
      const where = vi.fn().mockResolvedValue(undefined)
      vi.mocked(db.delete).mockReturnValueOnce({ where } as never)
      return where
    }

    function deletedImageId(where: Mock): unknown {
      return new PgDialect().sqlToQuery(where.mock.calls[0]?.[0] as SQL).params[0]
    }

    async function patchCover(
      fields: Record<string, string>,
      image: { buffer: Buffer } | null = { buffer: Buffer.from('cover') },
    ): Promise<Response> {
      const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
      mockAdminAuth()
      return apiMultipartRequest(`/v1/admin/lists/${LIST_ROW.id}`, {
        method: 'PATCH',
        token,
        fields,
        image,
      })
    }

    beforeEach(() => {
      mockProcessImage.mockReset().mockResolvedValue({ image: COVER_ROW })
    })

    it('replaces the cover and deletes the previous image', async () => {
      mockFindListByIdWithOwner(WITH_COVER, OWNER_USER)
      const set = mockUpdateList({ ...LIST_ROW, coverImageId: COVER_ROW.id })
      const where = mockImageDelete()

      const response = await patchCover({})

      const body = adminListsUpdateResponseSchema.parse(await response.json())
      expect(response.status).toBe(200)
      expect(body.list.coverImage?.id).toBe(COVER_ROW.id)
      expect(mockProcessImage).toHaveBeenCalledWith(expect.any(Buffer), ADMIN_USER.id)
      expect(set).toHaveBeenCalledWith({ coverImageId: COVER_ROW.id })
      expect(deletedImageId(where)).toBe(OLD_COVER.id)
    })

    it('clears the cover from a JSON body and deletes its image', async () => {
      mockFindListByIdWithOwner(WITH_COVER, OWNER_USER)
      const set = mockUpdateList(LIST_ROW)
      const where = mockImageDelete()
      const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
      mockAdminAuth()

      const response = await apiRequest(`/v1/admin/lists/${LIST_ROW.id}`, {
        method: 'PATCH',
        token,
        body: { clearCoverImage: true },
      })

      const body = adminListsUpdateResponseSchema.parse(await response.json())
      expect(response.status).toBe(200)
      expect(body.list.coverImage).toBeNull()
      expect(set).toHaveBeenCalledWith({ coverImageId: null })
      expect(deletedImageId(where)).toBe(OLD_COVER.id)
    })

    it('keeps the cover when another field changes', async () => {
      mockFindListByIdWithOwner(WITH_COVER, OWNER_USER)
      const set = mockUpdateList({ ...WITH_COVER, title: 'Renamed' })

      const response = await patchCover({ title: 'Renamed' }, null)

      const body = adminListsUpdateResponseSchema.parse(await response.json())
      expect(body.list.coverImage?.id).toBe(OLD_COVER.id)
      expect(set).toHaveBeenCalledWith({ title: 'Renamed' })
      expect(db.delete).not.toHaveBeenCalled()
    })

    it('clears the occasion, date and note sent empty next to the cover', async () => {
      mockFindListByIdWithOwner(LIST_ROW, OWNER_USER)
      const set = mockUpdateList({ ...LIST_ROW, coverImageId: COVER_ROW.id })

      const response = await patchCover({ occasionTypeId: '', eventDate: '', personalNote: '' })

      expect(response.status).toBe(200)
      expect(set).toHaveBeenCalledWith({
        occasionTypeId: null,
        eventDate: null,
        personalNote: null,
        coverImageId: COVER_ROW.id,
      })
    })

    it('returns 422 when an image and clearCoverImage are both sent', async () => {
      mockFindListByIdWithOwner(WITH_COVER, OWNER_USER)

      const response = await patchCover({ clearCoverImage: 'true' })

      const body = (await response.json()) as { code: string }
      expect(response.status).toBe(422)
      expect(body.code).toBe('IMAGE_AND_CLEAR_CONFLICT')
      expect(mockProcessImage).not.toHaveBeenCalled()
    })

    it.each(['INVALID_IMAGE_TYPE', 'PAYLOAD_TOO_LARGE'])(
      'answers %s and keeps the current cover when the image is refused',
      async (errorCode) => {
        mockFindListByIdWithOwner(WITH_COVER, OWNER_USER)
        mockProcessImage.mockResolvedValue({ errorCode })

        const response = await patchCover({ title: 'Renamed' })

        expect(((await response.json()) as { code: string }).code).toBe(errorCode)
        expect(db.update).not.toHaveBeenCalled()
        expect(db.delete).not.toHaveBeenCalled()
      },
    )

    it('deletes the uploaded image when the write fails', async () => {
      mockFindListByIdWithOwner(WITH_COVER, OWNER_USER)
      vi.mocked(db.update).mockImplementationOnce(() => {
        throw new Error('write failed')
      })
      const where = mockImageDelete()

      const response = await patchCover({})

      expect(response.status).toBe(500)
      expect(deletedImageId(where)).toBe(COVER_ROW.id)
    })

    it('deletes the uploaded image when the publication is refused', async () => {
      mockFindListByIdWithOwner(WITH_COVER, OWNER_USER)
      const chain = {
        from: vi.fn().mockReturnThis(),
        innerJoin: vi.fn().mockReturnThis(),
        where: vi.fn().mockReturnThis(),
        for: vi.fn().mockResolvedValue([{ role: 'user', locale: 'fr' }]),
      }
      vi.mocked(db.select).mockReturnValueOnce(chain as never)
      const where = mockImageDelete()

      const response = await patchCover({ isInspiration: 'true' })

      expect(response.status).toBe(422)
      expect(db.delete).toHaveBeenCalledTimes(1)
      expect(deletedImageId(where)).toBe(COVER_ROW.id)
    })
  })
})

describe('DELETE /v1/admin/lists/:id', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(db.query.accessTokens.findFirst).mockResolvedValue(ACCESS_TOKEN_ENTRY)
    vi.mocked(db.execute).mockResolvedValue([] as never)
  })

  it('returns 204 and deletes the list row', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()
    mockDeleteList(LIST_ROW)

    const response = await apiRequest(`/v1/admin/lists/${LIST_ROW.id}`, {
      method: 'DELETE',
      token,
    })

    expect(response.status).toBe(204)
    expect(vi.mocked(db.delete)).toHaveBeenCalledWith(lists)
    expect(vi.mocked(db.update)).not.toHaveBeenCalled()
  })

  it('logs at warn level on a successful delete', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()
    mockDeleteList(LIST_ROW)

    await apiRequest(`/v1/admin/lists/${LIST_ROW.id}`, { method: 'DELETE', token })

    expect(vi.mocked(logger.warn)).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'admin_delete_list', listId: LIST_ROW.id }),
    )
  })

  it('returns 404 when the list does not exist (already deleted)', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()
    mockDeleteList(undefined)

    const response = await apiRequest(`/v1/admin/lists/${LIST_ROW.id}`, {
      method: 'DELETE',
      token,
    })

    expect(response.status).toBe(404)
  })

  it('returns 422 when id is not a UUID', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()

    const response = await apiRequest('/v1/admin/lists/not-a-uuid', {
      method: 'DELETE',
      token,
    })

    expect(response.status).toBe(422)
  })

  it('returns 403 when user is not admin', async () => {
    const token = await generateTestToken(NON_ADMIN_USER.id)
    mockNonAdminAuth()

    const response = await apiRequest(`/v1/admin/lists/${LIST_ROW.id}`, {
      method: 'DELETE',
      token,
    })

    expect(response.status).toBe(403)
  })

  it('returns 401 when no token is provided', async () => {
    const response = await apiRequest(`/v1/admin/lists/${LIST_ROW.id}`, { method: 'DELETE' })
    expect(response.status).toBe(401)
  })
})

describe('POST /v1/admin/lists/:id/restore', () => {
  it('no longer exists: answers 404 to an admin', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()

    const response = await apiRequest(`/v1/admin/lists/${LIST_ROW.id}/restore`, {
      method: 'POST',
      token,
    })

    expect(response.status).toBe(404)
    expect(vi.mocked(db.update)).not.toHaveBeenCalled()
  })
})

const TAG_GAMING_ROW = {
  id: '00000000-0000-0000-0000-000000000080',
  name: 'gaming',
  slug: 'gaming',
  createdByUserId: null,
  createdAt: new Date('2024-01-01'),
  updatedAt: new Date('2024-01-01'),
}

function listTagLink(tag: typeof TAG_GAMING_ROW): {
  listId: string
  tagId: string
  createdAt: Date
  updatedAt: Date
  tag: typeof TAG_GAMING_ROW
} {
  return {
    listId: LIST_ROW.id,
    tagId: tag.id,
    createdAt: new Date('2024-02-01'),
    updatedAt: new Date('2024-02-01'),
    tag,
  }
}
