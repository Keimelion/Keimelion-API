import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mapColumnsInSQLToAlias } from 'drizzle-orm'
import type { SQL } from 'drizzle-orm'
import { PgDialect } from 'drizzle-orm/pg-core'
import { db } from '../../db/client.js'
import { apiRequest } from '../../shared/test/api-request.js'
import { generateTestToken } from '../../shared/test/auth.js'
import {
  MAX_ITEM_SEARCH_QUERY_LENGTH,
  itemsGetResponseSchema,
  itemsListResponseSchema,
} from '@keimelion/sdk/schemas'

const ITEM_ROW = {
  id: '00000000-0000-0000-0000-000000000010',
  name: 'Test Item',
  description: 'A test item',
  gtin: null,
  imageId: null,
  createdByUserId: null,
  createdAt: new Date('2024-01-01'),
  updatedAt: new Date('2024-01-01'),
}

const OTHER_ITEM_ROW = {
  ...ITEM_ROW,
  id: '00000000-0000-0000-0000-000000000011',
  name: 'Other Item',
}

const SHOP_ROW = {
  id: '00000000-0000-0000-0000-000000000020',
  slug: 'amazon',
  name: 'Amazon',
  domain: 'amazon.com',
  logoUrl: null,
  isAffiliated: false,
  sortOrder: 0,
  createdAt: new Date('2024-01-01'),
  updatedAt: new Date('2024-01-01'),
}

interface SourceRow {
  id: string
  itemId: string
  shopId: string | null
  sourceUrl: string | null
  price: string | null
  currency: string
  createdAt: Date
  updatedAt: Date
  shop: typeof SHOP_ROW | null
}

const SOURCE_ROW: SourceRow = {
  id: '00000000-0000-0000-0000-000000000030',
  itemId: ITEM_ROW.id,
  shopId: null,
  sourceUrl: null,
  price: null,
  currency: 'EUR',
  createdAt: new Date('2024-01-01'),
  updatedAt: new Date('2024-01-01'),
  shop: null,
}

const SOURCE_WITH_SHOP_ROW = {
  ...SOURCE_ROW,
  id: '00000000-0000-0000-0000-000000000031',
  shopId: SHOP_ROW.id,
  shop: SHOP_ROW,
}

function itemWith(sources: SourceRow[]): typeof ITEM_ROW & {
  sources: SourceRow[]
  itemCategories: never[]
  itemTags: never[]
} {
  return { ...ITEM_ROW, sources, itemCategories: [], itemTags: [] }
}

function mockCountChain(total: number): ReturnType<typeof vi.fn> {
  const where = vi.fn().mockResolvedValueOnce([{ total }])
  vi.mocked(db.select).mockReturnValueOnce({ from: vi.fn(() => ({ where })) } as never)
  return where
}

describe('GET /v1/items', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('returns 200 with paginated items and embedded sources', async () => {
    vi.mocked(db.query.items.findMany).mockResolvedValueOnce([
      itemWith([SOURCE_ROW]),
      { ...OTHER_ITEM_ROW, sources: [], itemCategories: [], itemTags: [] },
    ] as never)
    mockCountChain(2)

    const response = await apiRequest('/v1/items')

    const body = await response.json() as {
      items: { id: string; name: string; sources: { itemId: string }[] }[]
      pagination: { total: number; page: number; limit: number }
    }
    itemsListResponseSchema.parse(body)
    expect(response.status).toBe(200)
    expect(body.items).toHaveLength(2)
    expect(body.pagination.total).toBe(2)
    expect(body.items[0]?.sources).toHaveLength(1)
    expect(body.items[0]?.sources[0]?.itemId).toBe(ITEM_ROW.id)
    expect(body.items[1]?.sources).toHaveLength(0)
  })

  it('embeds shop object on sources that reference a shop', async () => {
    vi.mocked(db.query.items.findMany).mockResolvedValueOnce([
      itemWith([SOURCE_WITH_SHOP_ROW]),
    ] as never)
    mockCountChain(1)

    const response = await apiRequest('/v1/items')

    const body = await response.json() as {
      items: { sources: { shopId: string | null; shop: { id: string; slug: string } | null }[] }[]
    }
    expect(response.status).toBe(200)
    expect(body.items[0]?.sources[0]?.shopId).toBe(SHOP_ROW.id)
    expect(body.items[0]?.sources[0]?.shop?.slug).toBe(SHOP_ROW.slug)
    expect(body.items[0]?.sources[0]?.shop).not.toHaveProperty('isActive')
  })

  it('returns shop=null when the source has no shopId', async () => {
    vi.mocked(db.query.items.findMany).mockResolvedValueOnce([itemWith([SOURCE_ROW])] as never)
    mockCountChain(1)

    const response = await apiRequest('/v1/items')

    const body = await response.json() as {
      items: { sources: { shopId: string | null; shop: unknown }[] }[]
    }
    expect(response.status).toBe(200)
    expect(body.items[0]?.sources[0]?.shopId).toBeNull()
    expect(body.items[0]?.sources[0]?.shop).toBeNull()
  })

  it('issues a single query for items with embedded sources+shop (no batch reloads)', async () => {
    vi.mocked(db.query.items.findMany).mockResolvedValueOnce([itemWith([SOURCE_WITH_SHOP_ROW])] as never)
    mockCountChain(1)

    await apiRequest('/v1/items')

    expect(vi.mocked(db.query.items.findMany)).toHaveBeenCalledTimes(1)
    expect(vi.mocked(db.query.itemSources.findMany)).not.toHaveBeenCalled()
    expect(vi.mocked(db.query.shops.findMany)).not.toHaveBeenCalled()
  })

  it('honours pagination query params', async () => {
    vi.mocked(db.query.items.findMany).mockResolvedValueOnce([itemWith([])] as never)
    mockCountChain(1)

    const response = await apiRequest('/v1/items?page=2&limit=5')

    const body = await response.json() as { pagination: { page: number; limit: number } }
    expect(response.status).toBe(200)
    expect(body.pagination.page).toBe(2)
    expect(body.pagination.limit).toBe(5)
  })

  it('does not require authentication', async () => {
    vi.mocked(db.query.items.findMany).mockResolvedValueOnce([itemWith([])] as never)
    mockCountChain(1)

    const response = await apiRequest('/v1/items')
    expect(response.status).toBe(200)
  })
})

describe('GET /v1/items search and category filters', () => {
  const CATEGORY_ID = 'abcdef12-3456-4789-8abc-def123456789'
  const dialect = new PgDialect()
  const ITEMS_QUERY_ALIAS = 'items'

  interface ValidationErrorBody {
    code: string
    metadata: { issues: { path: string; message: string }[] }
  }

  function findManyWhere(): SQL | undefined {
    return vi.mocked(db.query.items.findMany).mock.calls[0]?.[0]?.where as SQL | undefined
  }

  function renderFindManyWhere(): { sql: string; params: unknown[] } {
    const where = findManyWhere()
    if (!where) throw new Error('GET /v1/items queried the items without a filter')
    return dialect.sqlToQuery(mapColumnsInSQLToAlias(where, ITEMS_QUERY_ALIAS))
  }

  function renderCountWhere(countWhere: ReturnType<typeof vi.fn>): { sql: string; params: unknown[] } {
    return dialect.sqlToQuery(countWhere.mock.calls[0]?.[0] as SQL)
  }

  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('matches the query against item name, description, tag names and shop names, accent-insensitive', async () => {
    vi.mocked(db.query.items.findMany).mockResolvedValueOnce([itemWith([])] as never)
    const countWhere = mockCountChain(1)

    const response = await apiRequest('/v1/items?query=%20%C3%89couteurs%20')

    const body = await response.json() as { items: unknown[]; pagination: { total: number } }
    itemsListResponseSchema.parse(body)
    expect(response.status).toBe(200)
    expect(body.items).toHaveLength(1)
    const { sql, params } = renderFindManyWhere()
    expect(sql).toContain('immutable_unaccent("items"."name") ilike immutable_unaccent($1)')
    expect(sql).toContain('immutable_unaccent("items"."description") ilike')
    expect(sql).toContain('immutable_unaccent("tags"."name") ilike')
    expect(sql).toContain('immutable_unaccent("shops"."name") ilike')
    expect(params).toEqual(Array<string>(4).fill('%Écouteurs%'))
    expect(renderCountWhere(countWhere)).toMatchObject({ sql, params })
  })

  it('reports the filtered total and paginates the filtered items', async () => {
    vi.mocked(db.query.items.findMany).mockResolvedValueOnce([itemWith([])] as never)
    const countWhere = mockCountChain(3)

    const response = await apiRequest('/v1/items?query=headphones&page=2&limit=1')

    const body = await response.json() as {
      pagination: { page: number; limit: number; total: number; totalPages: number }
    }
    expect(response.status).toBe(200)
    expect(body.pagination).toEqual({ page: 2, limit: 1, total: 3, totalPages: 3 })
    expect(vi.mocked(db.query.items.findMany).mock.calls[0]?.[0]).toMatchObject({ limit: 1, offset: 1 })
    expect(renderCountWhere(countWhere).params).toContain('%headphones%')
  })

  it('escapes LIKE wildcards typed in the query', async () => {
    vi.mocked(db.query.items.findMany).mockResolvedValueOnce([] as never)
    mockCountChain(0)

    const response = await apiRequest('/v1/items?query=100%25_off')

    expect(response.status).toBe(200)
    expect(renderFindManyWhere().params[0]).toBe('%100\\%\\_off%')
  })

  it.each([
    ['an empty query', '?query='],
    ['a whitespace-only query', '?query=%20%20%20'],
    ['no filter', ''],
  ])('does not filter the catalog on %s', async (_label, search) => {
    vi.mocked(db.query.items.findMany).mockResolvedValueOnce([itemWith([])] as never)
    const countWhere = mockCountChain(1)

    const response = await apiRequest(`/v1/items${search}`)

    expect(response.status).toBe(200)
    expect(findManyWhere()).toBeUndefined()
    expect(countWhere).toHaveBeenCalledWith(undefined)
  })

  it('filters by a category id, lowercased, and its descendants', async () => {
    vi.mocked(db.query.items.findMany).mockResolvedValueOnce([itemWith([])] as never)
    const countWhere = mockCountChain(1)

    const response = await apiRequest(`/v1/items?category=${CATEGORY_ID.toUpperCase()}`)

    expect(response.status).toBe(200)
    const { sql, params } = renderFindManyWhere()
    expect(sql).toContain('with recursive "category_tree"')
    expect(sql).toContain('"categories"."id"::text = $1 or "categories"."slug" = $2')
    expect(sql).toContain('inner join "category_tree" on "child_categories"."parent_id" = "category_tree".id')
    expect(params).toEqual([CATEGORY_ID, CATEGORY_ID])
    expect(renderCountWhere(countWhere)).toMatchObject({ sql, params })
  })

  it('filters by a category slug', async () => {
    vi.mocked(db.query.items.findMany).mockResolvedValueOnce([itemWith([])] as never)
    mockCountChain(1)

    const response = await apiRequest('/v1/items?category=audio')

    expect(response.status).toBe(200)
    expect(renderFindManyWhere().params).toEqual(['audio', 'audio'])
  })

  it('combines the query and the category filters with AND', async () => {
    vi.mocked(db.query.items.findMany).mockResolvedValueOnce([itemWith([])] as never)
    mockCountChain(1)

    const response = await apiRequest('/v1/items?query=headphones&category=audio')

    expect(response.status).toBe(200)
    const { sql, params } = renderFindManyWhere()
    expect(sql).toMatch(
      /^\("items"\."id" in \(.+ilike.+\) and "items"\."id" in \(select "item_id" from "item_categories" where "item_categories"\."category_id" in \(\s+with recursive/s,
    )
    expect(params).toEqual([...Array<string>(4).fill('%headphones%'), 'audio', 'audio'])
  })

  it('returns an empty page, not an error, for an unknown category', async () => {
    vi.mocked(db.query.items.findMany).mockResolvedValueOnce([] as never)
    mockCountChain(0)

    const response = await apiRequest('/v1/items?category=does-not-exist')

    const body = await response.json() as { items: unknown[]; pagination: { total: number; totalPages: number } }
    itemsListResponseSchema.parse(body)
    expect(response.status).toBe(200)
    expect(body.items).toEqual([])
    expect(body.pagination).toMatchObject({ total: 0, totalPages: 0 })
  })

  it.each([
    ['not an id nor a slug', 'Not%20a%20slug!'],
    ['empty', ''],
    ['a single character', 'a'],
  ])('returns 422 when the category is %s', async (_label, category) => {
    const response = await apiRequest(`/v1/items?category=${category}`)

    const body = await response.json() as ValidationErrorBody
    expect(response.status).toBe(422)
    expect(body.code).toBe('UNPROCESSABLE_ENTITY')
    expect(body.metadata.issues).toEqual([
      { path: 'category', message: 'category must be a category id or a category slug', code: 'invalid_union' },
    ])
    expect(vi.mocked(db.query.items.findMany)).not.toHaveBeenCalled()
  })

  it('returns 422 when the query exceeds the maximum length', async () => {
    const query = 'a'.repeat(MAX_ITEM_SEARCH_QUERY_LENGTH + 1)

    const response = await apiRequest(`/v1/items?query=${query}`)

    const body = await response.json() as ValidationErrorBody
    expect(response.status).toBe(422)
    expect(body.metadata.issues[0]).toMatchObject({
      path: 'query',
      message: `query must contain at most ${String(MAX_ITEM_SEARCH_QUERY_LENGTH)} characters`,
    })
    expect(vi.mocked(db.query.items.findMany)).not.toHaveBeenCalled()
  })

  it('returns 500 when the catalog query fails', async () => {
    vi.mocked(db.query.items.findMany).mockRejectedValueOnce(new Error('connection lost'))
    mockCountChain(0)

    const response = await apiRequest('/v1/items?query=headphones')

    expect(response.status).toBe(500)
  })
})

describe('GET /v1/items/:id', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('returns 200 with item and embedded sources', async () => {
    vi.mocked(db.query.items.findFirst).mockResolvedValueOnce(itemWith([SOURCE_ROW]))

    const response = await apiRequest(`/v1/items/${ITEM_ROW.id}`)

    const body = await response.json() as { item: { id: string; sources: { itemId: string; shop: unknown }[] } }
    itemsGetResponseSchema.parse(body)
    expect(response.status).toBe(200)
    expect(body.item.id).toBe(ITEM_ROW.id)
    expect(body.item.sources).toHaveLength(1)
    expect(body.item.sources[0]?.itemId).toBe(ITEM_ROW.id)
    expect(body.item.sources[0]?.shop).toBeNull()
  })

  it('embeds shop on sources that reference one', async () => {
    vi.mocked(db.query.items.findFirst).mockResolvedValueOnce(itemWith([SOURCE_WITH_SHOP_ROW]))

    const response = await apiRequest(`/v1/items/${ITEM_ROW.id}`)

    const body = await response.json() as {
      item: { sources: { shop: { slug: string } | null }[] }
    }
    expect(response.status).toBe(200)
    expect(body.item.sources[0]?.shop?.slug).toBe(SHOP_ROW.slug)
  })

  it('does not return the original nor the affiliate URL of a source', async () => {
    const source = {
      ...SOURCE_WITH_SHOP_ROW,
      sourceUrl: 'https://www.amazon.fr/dp/B08N5WRWNW',
      originalUrl: 'https://www.amazon.fr/dp/B08N5WRWNW?tag=someone-21',
      affiliateUrl: 'https://www.amazon.fr/dp/B08N5WRWNW?tag=keimelion-21',
    }
    vi.mocked(db.query.items.findFirst).mockResolvedValueOnce(itemWith([source]))

    const response = await apiRequest(`/v1/items/${ITEM_ROW.id}`)

    const body = await response.json() as { item: { sources: Record<string, unknown>[] } }
    expect(response.status).toBe(200)
    expect(body.item.sources[0]?.sourceUrl).toBe(source.sourceUrl)
    expect(body.item.sources[0]).not.toHaveProperty('originalUrl')
    expect(body.item.sources[0]).not.toHaveProperty('affiliateUrl')
  })

  it('returns 404 when item does not exist', async () => {
    vi.mocked(db.query.items.findFirst).mockResolvedValueOnce(undefined)

    const response = await apiRequest(`/v1/items/${ITEM_ROW.id}`)
    expect(response.status).toBe(404)
  })

  it('returns 422 when id is not a UUID', async () => {
    const response = await apiRequest('/v1/items/not-a-uuid')
    expect(response.status).toBe(422)
  })

  it('does not require authentication', async () => {
    vi.mocked(db.query.items.findFirst).mockResolvedValueOnce(itemWith([]))

    const response = await apiRequest(`/v1/items/${ITEM_ROW.id}`)
    expect(response.status).toBe(200)
  })
})

const OWNER_USER = {
  id: '00000000-0000-0000-0000-000000000040',
  email: 'owner@example.com',
  username: 'owner',
  passwordHash: 'hashed',
  authProvider: 'email' as const,
  role: 'user' as const,
  avatarImageId: null,
  isCgvAccepted: true,
  cgvAcceptedAt: new Date('2024-01-01'),
  isMarketingOptedIn: false,
  emailVerifyToken: null,
  emailVerifyTokenExpiresAt: null,
  emailVerifiedAt: new Date('2024-01-02'),
  passwordResetToken: null,
  passwordResetTokenExpiresAt: null,
  lastActiveAt: null,
  deletedAt: null,
  bannedAt: null,
  banReason: null,
  createdAt: new Date('2024-01-01'),
  updatedAt: new Date('2024-01-01'),
}

const OWNED_ITEM_ROW = {
  ...ITEM_ROW,
  id: '00000000-0000-0000-0000-000000000050',
  createdByUserId: OWNER_USER.id,
}

const TAG_GAMING_ROW = {
  id: '00000000-0000-0000-0000-000000000070',
  name: 'gaming',
  slug: 'gaming',
  createdByUserId: OWNER_USER.id,
  createdAt: new Date('2024-01-01'),
  updatedAt: new Date('2024-01-01'),
}

const TAG_READING_ROW = {
  ...TAG_GAMING_ROW,
  id: '00000000-0000-0000-0000-000000000071',
  name: 'reading',
  slug: 'reading',
}

describe('POST /v1/items', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('returns 404 because products are added through POST /v1/lists/:id/items', async () => {
    const token = await generateTestToken(OWNER_USER.id)

    const response = await apiRequest('/v1/items', {
      method: 'POST',
      token,
      body: { name: 'Nintendo Switch' },
    })

    expect(response.status).toBe(404)
    expect(vi.mocked(db.insert)).not.toHaveBeenCalled()
  })
})

describe('PATCH /v1/items/:id', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('returns 404 because items are admin-only and the user update route is removed', async () => {
    const token = await generateTestToken(OWNER_USER.id)

    const response = await apiRequest(`/v1/items/${OWNED_ITEM_ROW.id}`, {
      method: 'PATCH',
      token,
      body: { name: 'Renamed' },
    })

    expect(response.status).toBe(404)
    expect(vi.mocked(db.query.items.findFirst)).not.toHaveBeenCalled()
    expect(vi.mocked(db.update)).not.toHaveBeenCalled()
  })
})

describe('items mapper hydrates tags', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('returns tags array on GET /v1/items/:id', async () => {
    vi.mocked(db.query.items.findFirst).mockResolvedValueOnce({
      ...ITEM_ROW,
      sources: [],
      itemCategories: [],
      itemTags: [
        { itemId: ITEM_ROW.id, tagId: TAG_GAMING_ROW.id, createdAt: new Date(), updatedAt: new Date(), tag: TAG_GAMING_ROW },
      ],
    } as never)

    const response = await apiRequest(`/v1/items/${ITEM_ROW.id}`)

    const body = await response.json() as {
      item: { tags: { slug: string; name: string }[] }
    }
    expect(response.status).toBe(200)
    expect(body.item.tags).toHaveLength(1)
    expect(body.item.tags[0]?.slug).toBe('gaming')
  })

  it('returns tags array on GET /v1/items (list)', async () => {
    vi.mocked(db.query.items.findMany).mockResolvedValueOnce([
      {
        ...ITEM_ROW,
        sources: [],
        itemCategories: [],
        itemTags: [
          { itemId: ITEM_ROW.id, tagId: TAG_READING_ROW.id, createdAt: new Date(), updatedAt: new Date(), tag: TAG_READING_ROW },
        ],
      },
    ] as never)
    mockCountChain(1)

    const response = await apiRequest('/v1/items')

    const body = await response.json() as { items: { tags: { slug: string }[] }[] }
    expect(response.status).toBe(200)
    expect(body.items[0]?.tags[0]?.slug).toBe('reading')
  })
})
