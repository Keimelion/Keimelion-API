import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mapColumnsInSQLToAlias } from 'drizzle-orm'
import type { SQL } from 'drizzle-orm'
import { PgDialect } from 'drizzle-orm/pg-core'
import { drizzle } from 'drizzle-orm/postgres-js'
import { db } from '../../db/client.js'
import * as schema from '../../db/entities/index.js'
import { env } from '../../config/env.js'
import { apiRequest } from '../../shared/test/api-request.js'
import { generateTestToken, makeAccessTokenEntry } from '../../shared/test/auth.js'
import { makeAdminUser } from '../../shared/test/fixtures/users.js'
import {
  MAX_ITEM_NAME_LENGTH,
  MAX_ITEM_SEARCH_QUERY_LENGTH,
  MAX_SOURCE_URL_LENGTH,
  itemsGetResponseSchema,
  itemsListResponseSchema,
  itemsPreviewFromUrlResponseSchema,
  listsAddItemRequestSchema,
} from '@keimelion/sdk/schemas'

const { mockDownloadPublicImage, mockScrapeProduct } = vi.hoisted(() => ({
  mockDownloadPublicImage: vi.fn(),
  mockScrapeProduct: vi.fn(),
}))

vi.mock('../../shared/utils/public-image.js', () => ({
  downloadPublicImage: mockDownloadPublicImage,
}))
vi.mock('./scrapers/scraper.dispatcher.js', () => ({
  scrapeProduct: mockScrapeProduct,
}))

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
  trendingScore: number
} {
  return { ...ITEM_ROW, sources, itemCategories: [], itemTags: [], trendingScore: 0 }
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
      { ...OTHER_ITEM_ROW, sources: [], itemCategories: [], itemTags: [], trendingScore: 0 },
    ] as never)
    mockCountChain(2)

    const response = await apiRequest('/v1/items')

    const body = (await response.json()) as {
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

    const body = (await response.json()) as {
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

    const body = (await response.json()) as {
      items: { sources: { shopId: string | null; shop: unknown }[] }[]
    }
    expect(response.status).toBe(200)
    expect(body.items[0]?.sources[0]?.shopId).toBeNull()
    expect(body.items[0]?.sources[0]?.shop).toBeNull()
  })

  it('issues a single query for items with embedded sources+shop (no batch reloads)', async () => {
    vi.mocked(db.query.items.findMany).mockResolvedValueOnce([
      itemWith([SOURCE_WITH_SHOP_ROW]),
    ] as never)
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

    const body = (await response.json()) as { pagination: { page: number; limit: number } }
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

const dialect = new PgDialect()
const renderingDb = drizzle.mock({ schema })
const TRENDING_SCORE =
  'coalesce((select "score" from "item_trending_scores" where "item_trending_scores"."item_id" = "items"."id"), 0)'

interface ValidationErrorBody {
  code: string
  metadata: { issues: { path: string; message: string }[] }
}

describe('GET /v1/items search and category filters', () => {
  const CATEGORY_ID = 'abcdef12-3456-4789-8abc-def123456789'
  const ITEMS_QUERY_ALIAS = 'items'

  function findManyWhere(): SQL | undefined {
    return vi.mocked(db.query.items.findMany).mock.calls[0]?.[0]?.where as SQL | undefined
  }

  function renderFindManyWhere(): { sql: string; params: unknown[] } {
    const where = findManyWhere()
    if (!where) throw new Error('GET /v1/items queried the items without a filter')
    return dialect.sqlToQuery(mapColumnsInSQLToAlias(where, ITEMS_QUERY_ALIAS))
  }

  function renderCountWhere(countWhere: ReturnType<typeof vi.fn>): {
    sql: string
    params: unknown[]
  } {
    return dialect.sqlToQuery(countWhere.mock.calls[0]?.[0] as SQL)
  }

  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('matches the query against item name, description, tag names and shop names, accent-insensitive', async () => {
    vi.mocked(db.query.items.findMany).mockResolvedValueOnce([itemWith([])] as never)
    const countWhere = mockCountChain(1)

    const response = await apiRequest('/v1/items?query=%20%C3%89couteurs%20')

    const body = (await response.json()) as { items: unknown[]; pagination: { total: number } }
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

    const body = (await response.json()) as {
      pagination: { page: number; limit: number; total: number; totalPages: number }
    }
    expect(response.status).toBe(200)
    expect(body.pagination).toEqual({ page: 2, limit: 1, total: 3, totalPages: 3 })
    expect(vi.mocked(db.query.items.findMany).mock.calls[0]?.[0]).toMatchObject({
      limit: 1,
      offset: 1,
    })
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
    expect(sql).toContain(
      'inner join "category_tree" on "child_categories"."parent_id" = "category_tree".id',
    )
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

    const body = (await response.json()) as {
      items: unknown[]
      pagination: { total: number; totalPages: number }
    }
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

    const body = (await response.json()) as ValidationErrorBody
    expect(response.status).toBe(422)
    expect(body.code).toBe('UNPROCESSABLE_ENTITY')
    expect(body.metadata.issues).toEqual([
      {
        path: 'category',
        message: 'category must be a category id or a category slug',
        code: 'invalid_union',
      },
    ])
    expect(vi.mocked(db.query.items.findMany)).not.toHaveBeenCalled()
  })

  it('returns 422 when the query exceeds the maximum length', async () => {
    const query = 'a'.repeat(MAX_ITEM_SEARCH_QUERY_LENGTH + 1)

    const response = await apiRequest(`/v1/items?query=${query}`)

    const body = (await response.json()) as ValidationErrorBody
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

describe('GET /v1/items trending sort', () => {
  function renderCatalogQuery(): string {
    const config = vi.mocked(db.query.items.findMany).mock.calls[0]?.[0]
    return renderingDb.query.items.findMany(config).toSQL().sql
  }

  function orderByClause(query: string): string {
    return query.slice(query.lastIndexOf(' order by '), query.lastIndexOf(' limit '))
  }

  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('orders by score desc, then newest first, then id, counting an item without a score as 0', async () => {
    vi.mocked(db.query.items.findMany).mockResolvedValueOnce([
      { ...itemWith([]), trendingScore: 12 },
      { ...OTHER_ITEM_ROW, sources: [], itemCategories: [], itemTags: [], trendingScore: 0 },
    ] as never)
    mockCountChain(2)

    const response = await apiRequest('/v1/items?sort=trending:desc')

    const body = itemsListResponseSchema.parse(await response.json())
    expect(response.status).toBe(200)
    expect(body.items.map((item) => [item.id, item.trendingScore])).toEqual([
      [ITEM_ROW.id, 12],
      [OTHER_ITEM_ROW.id, 0],
    ])
    expect(orderByClause(renderCatalogQuery())).toBe(
      ` order by ${TRENDING_SCORE} desc, "items"."created_at" desc, "items"."id" asc`,
    )
  })

  it('orders trending:asc by score asc with the same tie-breakers', async () => {
    mockCountChain(0)

    const response = await apiRequest('/v1/items?sort=trending:asc')

    expect(response.status).toBe(200)
    expect(orderByClause(renderCatalogQuery())).toBe(
      ` order by ${TRENDING_SCORE} asc, "items"."created_at" desc, "items"."id" asc`,
    )
  })

  it('keeps the newest-first order without a sort, and still returns each trending score', async () => {
    vi.mocked(db.query.items.findMany).mockResolvedValueOnce([
      { ...itemWith([]), trendingScore: 4 },
    ] as never)
    mockCountChain(1)

    const response = await apiRequest('/v1/items')

    const body = itemsListResponseSchema.parse(await response.json())
    expect(body.items[0]?.trendingScore).toBe(4)
    const query = renderCatalogQuery()
    expect(orderByClause(query)).toBe(' order by "items"."created_at" desc')
    expect(query).toContain(`${TRENDING_SCORE} as "trending_score"`)
  })

  it('paginates the trending order', async () => {
    mockCountChain(30)

    const response = await apiRequest('/v1/items?sort=trending:desc&page=3&limit=5')

    expect(response.status).toBe(200)
    expect(vi.mocked(db.query.items.findMany).mock.calls[0]?.[0]).toMatchObject({
      limit: 5,
      offset: 10,
    })
  })

  it('combines the sort with the query, category and tag filters, on the list and the total', async () => {
    const countWhere = mockCountChain(1)

    const response = await apiRequest(
      '/v1/items?sort=trending:desc&query=lego&category=toys&tag=gaming',
    )

    expect(response.status).toBe(200)
    const query = renderCatalogQuery()
    expect(query).toMatch(
      /ilike.+with recursive "category_tree".+"tags"\."slug" = \$\d+\)+ order by coalesce/s,
    )
    expect(dialect.sqlToQuery(countWhere.mock.calls[0]?.[0] as SQL).params).toEqual([
      ...Array<string>(4).fill('%lego%'),
      'toys',
      'toys',
      'gaming',
      'gaming',
    ])
  })

  it.each([
    ['an unknown field', 'popularity:desc'],
    ['a field the catalog does not sort on', 'createdAt:desc'],
    ['an unknown direction', 'trending:down'],
    ['no direction', 'trending'],
    ['an extra segment', 'trending:desc:asc'],
    ['an empty value', ''],
  ])('returns 422 for %s', async (_label, sort) => {
    const response = await apiRequest(`/v1/items?sort=${sort}`)

    const body = (await response.json()) as ValidationErrorBody
    expect(response.status).toBe(422)
    expect(body.code).toBe('UNPROCESSABLE_ENTITY')
    expect(body.metadata.issues[0]?.path).toMatch(/^sort/)
    expect(vi.mocked(db.query.items.findMany)).not.toHaveBeenCalled()
  })
})

describe('GET /v1/items/:id', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('returns 200 with item and embedded sources', async () => {
    vi.mocked(db.query.items.findFirst).mockResolvedValueOnce(itemWith([SOURCE_ROW]))

    const response = await apiRequest(`/v1/items/${ITEM_ROW.id}`)

    const body = (await response.json()) as {
      item: { id: string; sources: { itemId: string; shop: unknown }[] }
    }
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

    const body = (await response.json()) as {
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

    const body = (await response.json()) as { item: { sources: Record<string, unknown>[] } }
    expect(response.status).toBe(200)
    expect(body.item.sources[0]?.sourceUrl).toBe(source.sourceUrl)
    expect(body.item.sources[0]).not.toHaveProperty('originalUrl')
    expect(body.item.sources[0]).not.toHaveProperty('affiliateUrl')
  })

  it('returns the stored trending score of the item', async () => {
    vi.mocked(db.query.items.findFirst).mockResolvedValueOnce({
      ...itemWith([]),
      trendingScore: 9,
    } as never)

    const response = await apiRequest(`/v1/items/${ITEM_ROW.id}`)

    expect(response.status).toBe(200)
    expect(itemsGetResponseSchema.parse(await response.json()).item.trendingScore).toBe(9)
    const config = vi.mocked(db.query.items.findFirst).mock.calls[0]?.[0]
    expect(renderingDb.query.items.findFirst(config).toSQL().sql).toContain(
      `${TRENDING_SCORE} as "trending_score"`,
    )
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
  cgvAcceptedAt: new Date('2024-01-01'),
  isMarketingOptedIn: false,
  emailVerifyTokenHash: null,
  emailVerifyTokenExpiresAt: null,
  emailVerifiedAt: new Date('2024-01-02'),
  passwordResetTokenHash: null,
  passwordResetTokenExpiresAt: null,
  pendingEmail: null,
  emailChangeTokenHash: null,
  emailChangeTokenExpiresAt: null,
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
      trendingScore: 0,
      itemTags: [
        {
          itemId: ITEM_ROW.id,
          tagId: TAG_GAMING_ROW.id,
          createdAt: new Date(),
          updatedAt: new Date(),
          tag: TAG_GAMING_ROW,
        },
      ],
    } as never)

    const response = await apiRequest(`/v1/items/${ITEM_ROW.id}`)

    const body = (await response.json()) as {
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
        trendingScore: 0,
        itemTags: [
          {
            itemId: ITEM_ROW.id,
            tagId: TAG_READING_ROW.id,
            createdAt: new Date(),
            updatedAt: new Date(),
            tag: TAG_READING_ROW,
          },
        ],
      },
    ] as never)
    mockCountChain(1)

    const response = await apiRequest('/v1/items')

    const body = (await response.json()) as { items: { tags: { slug: string }[] }[] }
    expect(response.status).toBe(200)
    expect(body.items[0]?.tags[0]?.slug).toBe('reading')
  })
})

describe('POST /v1/items/from-url', () => {
  const AUTH_USER = makeAdminUser({ id: '00000000-0000-0000-0000-000000000060', role: 'user' })
  const SCRAPED_URL = 'https://tiny-shop.example/product/42'
  const SCRAPED_HOST = 'tiny-shop.example'
  const SCRAPED_IMAGE_URL = 'https://cdn.tiny-shop.example/42.jpg'
  const SUBMITTED_URL =
    'https://amazon.fr/Casque-Audio/dp/B08N5WRWNW/ref=sr_1_1?tag=other-21&utm_source=news'
  const CANONICAL_URL = 'https://www.amazon.fr/dp/B08N5WRWNW'
  const EMPTY_PAGE = { title: null, priceAmount: null, priceCurrency: null, imageUrl: null }
  const AMAZON_FR_SHOP_ROW = { ...SHOP_ROW, domain: 'amazon.fr' }

  const IMAGE_ROW = {
    id: '00000000-0000-0000-0000-00000000b001',
    hash: 'b'.repeat(64),
    fileKey: 'bb/bb/' + 'b'.repeat(64),
    mime: 'image/png',
    sizeBytes: 4,
    width: 640,
    height: 480,
    uploadedBy: AUTH_USER.id,
    createdAt: new Date('2024-05-01'),
    updatedAt: new Date('2024-05-01'),
  }

  interface ErrorBody {
    code: string
    metadata: { issues?: { path: string }[] }
  }

  function mockAuthChain(): void {
    vi.mocked(db.query.accessTokens.findFirst).mockResolvedValue(makeAccessTokenEntry(AUTH_USER.id))
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(AUTH_USER)
  }

  function mockUrlHolder(source: object, item: object = { ...ITEM_ROW, image: null }): void {
    vi.mocked(db.query.shops.findMany).mockResolvedValueOnce([AMAZON_FR_SHOP_ROW] as never)
    vi.mocked(db.query.itemSources.findFirst).mockResolvedValueOnce({
      ...SOURCE_ROW,
      shopId: AMAZON_FR_SHOP_ROW.id,
      sourceUrl: CANONICAL_URL,
      shop: AMAZON_FR_SHOP_ROW,
      item,
      ...source,
    } as never)
  }

  async function postFromUrl(body: unknown): Promise<Response> {
    const token = await generateTestToken(AUTH_USER.id)
    return apiRequest('/v1/items/from-url', { method: 'POST', token, body })
  }

  async function draftOf(response: Response): Promise<Record<string, unknown>> {
    return itemsPreviewFromUrlResponseSchema.parse(await response.json()).draft
  }

  function expectNothingWritten(): void {
    expect(vi.mocked(db.insert)).not.toHaveBeenCalled()
    expect(vi.mocked(db.update)).not.toHaveBeenCalled()
    expect(mockDownloadPublicImage).not.toHaveBeenCalled()
  }

  beforeEach(() => {
    vi.clearAllMocks()
    mockScrapeProduct.mockResolvedValue(EMPTY_PAGE)
  })

  it('returns 200 with a draft from the scraped title, image and price, and writes nothing', async () => {
    mockAuthChain()
    mockScrapeProduct.mockResolvedValueOnce({
      title: '  Wireless\n  headphones ',
      priceAmount: '129,9',
      priceCurrency: 'usd',
      imageUrl: SCRAPED_IMAGE_URL,
    })

    const response = await postFromUrl({ sourceUrl: SCRAPED_URL })

    expect(response.status).toBe(200)
    expect(await draftOf(response)).toEqual({
      name: 'Wireless headphones',
      sourceUrl: SCRAPED_URL,
      price: '129.9',
      currency: 'USD',
      imageUrl: SCRAPED_IMAGE_URL,
    })
    expect(mockScrapeProduct).toHaveBeenCalledWith(new URL(SCRAPED_URL))
    expectNothingWritten()
  })

  it('does not depend on any list and checks no list access', async () => {
    mockAuthChain()

    const response = await postFromUrl({ sourceUrl: SCRAPED_URL })

    expect(response.status).toBe(200)
    expect(vi.mocked(db.query.lists.findFirst)).not.toHaveBeenCalled()
  })

  it('answers a draft that POST /v1/lists/:id/items accepts unchanged', async () => {
    mockAuthChain()
    mockScrapeProduct.mockResolvedValueOnce({
      ...EMPTY_PAGE,
      title: 'Lamp',
      imageUrl: SCRAPED_IMAGE_URL,
    })

    const draft = await draftOf(await postFromUrl({ sourceUrl: SCRAPED_URL }))

    expect(listsAddItemRequestSchema.safeParse(draft).success).toBe(true)
  })

  it('returns a minimal draft named after the shop host when the page cannot be scraped', async () => {
    mockAuthChain()

    const response = await postFromUrl({ sourceUrl: SCRAPED_URL })

    expect(response.status).toBe(200)
    expect(await draftOf(response)).toEqual({
      name: SCRAPED_HOST,
      sourceUrl: SCRAPED_URL,
      currency: 'EUR',
    })
    expectNothingWritten()
  })

  it('leaves out a scraped image URL that is not a valid https image URL', async () => {
    mockAuthChain()
    const overlong = `https://cdn.tiny-shop.example/${'a'.repeat(MAX_SOURCE_URL_LENGTH)}`
    mockScrapeProduct.mockResolvedValueOnce({ ...EMPTY_PAGE, title: 'Lamp', imageUrl: overlong })

    expect(await draftOf(await postFromUrl({ sourceUrl: SCRAPED_URL }))).not.toHaveProperty(
      'imageUrl',
    )
  })

  it.each([
    { case: 'no currency', priceAmount: '19.99', priceCurrency: null },
    { case: 'an unsupported currency', priceAmount: '19.99', priceCurrency: 'XYZ' },
    { case: 'a malformed amount', priceAmount: '12,345.678', priceCurrency: 'EUR' },
    { case: 'an ambiguous dotted thousands amount', priceAmount: '1.299', priceCurrency: 'EUR' },
  ])('leaves out a scraped price with $case', async ({ priceAmount, priceCurrency }) => {
    mockAuthChain()
    mockScrapeProduct.mockResolvedValueOnce({ ...EMPTY_PAGE, priceAmount, priceCurrency })

    const draft = await draftOf(await postFromUrl({ sourceUrl: SCRAPED_URL }))

    expect(draft).not.toHaveProperty('price')
    expect(draft.currency).toBe('EUR')
  })

  it.each([
    { priceAmount: '1299.99', expected: '1299.99' },
    { priceAmount: ' 19,9 ', expected: '19.9' },
    { priceAmount: '1 299,99', expected: '1299.99' },
    { priceAmount: '1 299,99', expected: '1299.99' },
    { priceAmount: '1.299,99', expected: '1299.99' },
    { priceAmount: '1,299.99', expected: '1299.99' },
    { priceAmount: '1,299', expected: '1299' },
  ])(
    'normalizes the scraped price $priceAmount to $expected',
    async ({ priceAmount, expected }) => {
      mockAuthChain()
      mockScrapeProduct.mockResolvedValueOnce({ ...EMPTY_PAGE, priceAmount, priceCurrency: 'EUR' })

      expect((await draftOf(await postFromUrl({ sourceUrl: SCRAPED_URL }))).price).toBe(expected)
    },
  )

  it('truncates a scraped title to the maximum item name length', async () => {
    mockAuthChain()
    mockScrapeProduct.mockResolvedValueOnce({
      ...EMPTY_PAGE,
      title: '🎧'.repeat(MAX_ITEM_NAME_LENGTH + 10),
    })

    const draft = await draftOf(await postFromUrl({ sourceUrl: SCRAPED_URL }))

    expect(draft.name).toBe('🎧'.repeat(MAX_ITEM_NAME_LENGTH))
  })

  it('drafts the item already known by the normalized URL without scraping the page', async () => {
    mockAuthChain()
    mockUrlHolder({ price: '19.90', currency: 'GBP' })

    const response = await postFromUrl({ sourceUrl: SUBMITTED_URL })

    expect(response.status).toBe(200)
    expect(await draftOf(response)).toEqual({
      name: ITEM_ROW.name,
      sourceUrl: SUBMITTED_URL,
      price: '19.90',
      currency: 'GBP',
    })
    expect(mockScrapeProduct).not.toHaveBeenCalled()
    expectNothingWritten()
  })

  it('drafts a known item with the https URL of its stored image', async () => {
    const uploadsBaseUrl = env.UPLOADS_PUBLIC_BASE_URL
    env.UPLOADS_PUBLIC_BASE_URL = 'https://cdn.keimelion.test/uploads'
    mockAuthChain()
    mockUrlHolder({}, { ...ITEM_ROW, imageId: IMAGE_ROW.id, image: IMAGE_ROW })

    const draft = await draftOf(await postFromUrl({ sourceUrl: SUBMITTED_URL }))
    env.UPLOADS_PUBLIC_BASE_URL = uploadsBaseUrl

    expect(draft.imageUrl).toBe(`https://cdn.keimelion.test/uploads/${IMAGE_ROW.fileKey}-1600.webp`)
  })

  it.each([
    'not a url',
    'http://tiny-shop.example/product/42',
    'ftp://tiny-shop.example/product/42',
    'javascript:alert(1)',
    'data:text/html,hello',
  ])('returns 422 without scraping for the URL %s', async (sourceUrl) => {
    mockAuthChain()

    const response = await postFromUrl({ sourceUrl })

    const body = (await response.json()) as ErrorBody
    expect(response.status).toBe(422)
    expect(body.metadata.issues?.[0]?.path).toBe('sourceUrl')
    expect(mockScrapeProduct).not.toHaveBeenCalled()
  })

  it('returns 422 when the URL is missing or extra keys are sent', async () => {
    mockAuthChain()
    mockAuthChain()

    const missing = await postFromUrl({})
    const extra = await postFromUrl({ sourceUrl: SCRAPED_URL, name: 'x' })

    expect(missing.status).toBe(422)
    expect(extra.status).toBe(422)
    expect(mockScrapeProduct).not.toHaveBeenCalled()
  })

  it('returns 500 when the source URL lookup fails', async () => {
    mockAuthChain()
    vi.mocked(db.query.itemSources.findFirst).mockRejectedValueOnce(new Error('connection lost'))

    const response = await postFromUrl({ sourceUrl: SCRAPED_URL })

    expect(response.status).toBe(500)
    expect(mockScrapeProduct).not.toHaveBeenCalled()
  })

  it('returns 401 when not authenticated', async () => {
    const response = await apiRequest('/v1/items/from-url', {
      method: 'POST',
      body: { sourceUrl: SCRAPED_URL },
    })

    expect(response.status).toBe(401)
    expect(mockScrapeProduct).not.toHaveBeenCalled()
  })

  it('no longer serves the list-scoped route POST /v1/lists/:id/items/from-url', async () => {
    mockAuthChain()

    const token = await generateTestToken(AUTH_USER.id)

    const response = await apiRequest(
      '/v1/lists/00000000-0000-0000-0000-000000000010/items/from-url',
      {
        method: 'POST',
        token,
        body: { sourceUrl: SCRAPED_URL },
      },
    )

    expect(response.status).toBe(404)
    expect(mockScrapeProduct).not.toHaveBeenCalled()
  })
})
