import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mapColumnsInSQLToAlias } from 'drizzle-orm'
import type { SQL } from 'drizzle-orm'
import { PgDialect } from 'drizzle-orm/pg-core'
import { db } from '../../db/client.js'
import { apiRequest } from '../../shared/test/api-request.js'
import { generateTestToken, makeAccessTokenEntry } from '../../shared/test/auth.js'
import { makeAdminUser } from '../../shared/test/fixtures/users.js'
import { buildListShareCode } from '../../shared/utils/slug.js'
import {
  ITEM_PRICE_RANGE_REVERSED_MESSAGE,
  itemsGetResponseSchema,
  itemsListResponseSchema,
  itemsListTagsResponseSchema,
  MAX_CATALOG_TAGS,
} from '@keimelion/sdk/schemas'

const AUTH_USER = makeAdminUser({ id: '00000000-0000-0000-0000-000000000060', role: 'user' })
const TAG_ID = 'abcdef12-3456-4789-8abc-def123456789'
const FIRST_LIST_ID = '00000000-0000-0000-0000-000000000070'
const SECOND_LIST_ID = '00000000-0000-0000-0000-000000000071'
const ITEMS_QUERY_ALIAS = 'items'
const dialect = new PgDialect()

const ITEM_ROW = {
  id: '00000000-0000-0000-0000-000000000010',
  name: 'Test Item',
  description: null,
  gtin: null,
  imageId: null,
  image: null,
  createdByUserId: null,
  createdAt: new Date('2024-01-01'),
  updatedAt: new Date('2024-01-01'),
  sources: [],
  itemCategories: [],
  itemTags: [],
  trendingScore: 0,
}

const OTHER_ITEM_ROW = {
  ...ITEM_ROW,
  id: '00000000-0000-0000-0000-000000000011',
  name: 'Other Item',
}

function mockCountChain(total: number): ReturnType<typeof vi.fn> {
  const where = vi.fn().mockResolvedValueOnce([{ total }])
  vi.mocked(db.select).mockReturnValueOnce({ from: vi.fn(() => ({ where })) } as never)
  return where
}

function mockMembershipChain(rows: { itemId: string; listId: string }[]): ReturnType<typeof vi.fn> {
  const where = vi.fn().mockResolvedValueOnce(rows)
  const chain = { from: vi.fn(), innerJoin: vi.fn(), where }
  chain.from.mockReturnValue(chain)
  chain.innerJoin.mockReturnValue(chain)
  vi.mocked(db.select).mockReturnValueOnce(chain as never)
  return where
}

interface TagsChain {
  from: ReturnType<typeof vi.fn>
  innerJoin: ReturnType<typeof vi.fn>
  groupBy: ReturnType<typeof vi.fn>
  orderBy: ReturnType<typeof vi.fn>
  limit: ReturnType<typeof vi.fn>
}

function mockTagsChain(tags: { id: string; name: string; slug: string }[]): TagsChain {
  const chain: TagsChain = {
    from: vi.fn(),
    innerJoin: vi.fn(),
    groupBy: vi.fn(),
    orderBy: vi.fn(),
    limit: vi.fn().mockResolvedValueOnce(tags),
  }
  chain.from.mockReturnValue(chain)
  chain.innerJoin.mockReturnValue(chain)
  chain.groupBy.mockReturnValue(chain)
  chain.orderBy.mockReturnValue(chain)
  vi.mocked(db.select).mockReturnValueOnce(chain as never)
  return chain
}

function mockSignedIn(): void {
  vi.mocked(db.query.accessTokens.findFirst).mockResolvedValue(makeAccessTokenEntry(AUTH_USER.id))
  vi.mocked(db.query.users.findFirst).mockResolvedValue(AUTH_USER)
}

function renderFindManyWhere(): { sql: string; params: unknown[] } {
  const where = vi.mocked(db.query.items.findMany).mock.calls[0]?.[0]?.where as SQL | undefined
  if (!where) throw new Error('GET /v1/items queried the items without a filter')
  return dialect.sqlToQuery(mapColumnsInSQLToAlias(where, ITEMS_QUERY_ALIAS))
}

describe('GET /v1/items tag filter', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('filters by a tag id, lowercased, or a tag slug, on the list and the total', async () => {
    vi.mocked(db.query.items.findMany).mockResolvedValueOnce([ITEM_ROW] as never)
    const countWhere = mockCountChain(1)

    const response = await apiRequest(`/v1/items?tag=${TAG_ID.toUpperCase()}`)

    expect(response.status).toBe(200)
    const { sql, params } = renderFindManyWhere()
    expect(sql).toBe(
      '"items"."id" in (select "item_tags"."item_id" from "item_tags" inner join "tags" on "tags"."id" = "item_tags"."tag_id" where ("tags"."id"::text = $1 or "tags"."slug" = $2))',
    )
    expect(params).toEqual([TAG_ID, TAG_ID])
    expect(dialect.sqlToQuery(countWhere.mock.calls[0]?.[0] as SQL)).toMatchObject({ params })
  })

  it('combines the tag with the category filter', async () => {
    vi.mocked(db.query.items.findMany).mockResolvedValueOnce([] as never)
    mockCountChain(0)

    const response = await apiRequest('/v1/items?category=audio&tag=gaming')

    expect(response.status).toBe(200)
    const { sql, params } = renderFindManyWhere()
    expect(sql).toMatch(/item_categories.+ and "items"\."id" in \(select "item_tags"\."item_id"/s)
    expect(params).toEqual(['audio', 'audio', 'gaming', 'gaming'])
  })

  it('returns 422 for a tag that is neither an id nor a slug', async () => {
    const response = await apiRequest('/v1/items?tag=Not%20a%20slug!')

    const body = (await response.json()) as {
      metadata: { issues: { path: string; message: string }[] }
    }
    expect(response.status).toBe(422)
    expect(body.metadata.issues[0]).toMatchObject({
      path: 'tag',
      message: 'tag must be a tag id or a tag slug',
    })
    expect(vi.mocked(db.query.items.findMany)).not.toHaveBeenCalled()
  })
})

describe('GET /v1/items budget and shop filters', () => {
  const CHEAPEST_PRICE =
    'round(min("item_sources"."price" * "budget_currencies"."usd_rate" / "source_currencies"."usd_rate"), 2)'

  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('bounds the cheapest converted source of each item, on the list and the total', async () => {
    vi.mocked(db.query.items.findMany).mockResolvedValueOnce([ITEM_ROW] as never)
    const countWhere = mockCountChain(1)

    const response = await apiRequest('/v1/items?minPrice=10&maxPrice=49.99&currency=USD')

    expect(response.status).toBe(200)
    expect(itemsListResponseSchema.parse(await response.json()).items).toHaveLength(1)
    const { sql, params } = renderFindManyWhere()
    expect(sql).toContain(
      `group by "item_sources"."item_id" having (${CHEAPEST_PRICE} >= $2::numeric and ${CHEAPEST_PRICE} <= $3::numeric)`,
    )
    expect(params).toEqual(['USD', '10', '49.99'])
    expect(dialect.sqlToQuery(countWhere.mock.calls[0]?.[0] as SQL)).toMatchObject({ params })
  })

  it.each([
    ['minPrice=10', '>= $2::numeric)', ['EUR', '10']],
    ['maxPrice=10', '<= $2::numeric)', ['EUR', '10']],
  ])('applies a single bound, in EUR by default (%s)', async (search, condition, expected) => {
    vi.mocked(db.query.items.findMany).mockResolvedValueOnce([] as never)
    mockCountChain(0)

    const response = await apiRequest(`/v1/items?${search}`)

    expect(response.status).toBe(200)
    const { sql, params } = renderFindManyWhere()
    expect(sql).toContain(`having ${CHEAPEST_PRICE} ${condition}`)
    expect(params).toEqual(expected)
  })

  it('does not filter on a currency without a bound', async () => {
    vi.mocked(db.query.items.findMany).mockResolvedValueOnce([] as never)
    mockCountChain(0)

    const response = await apiRequest('/v1/items?currency=USD')

    expect(response.status).toBe(200)
    expect(vi.mocked(db.query.items.findMany).mock.calls[0]?.[0]?.where).toBeUndefined()
  })

  it('filters by the normalized shop domain and answers an empty page when none matches', async () => {
    vi.mocked(db.query.items.findMany).mockResolvedValueOnce([] as never)
    mockCountChain(0)

    const response = await apiRequest('/v1/items?shop=WWW.Unknown-Shop.com')

    expect(response.status).toBe(200)
    expect(itemsListResponseSchema.parse(await response.json())).toMatchObject({
      items: [],
      pagination: { total: 0 },
    })
    const { sql, params } = renderFindManyWhere()
    expect(sql).toBe(
      '"items"."id" in (select "item_sources"."item_id" from "item_sources" inner join "shops" on "shops"."id" = "item_sources"."shop_id" where "shops"."domain" = $1)',
    )
    expect(params).toEqual(['unknown-shop.com'])
  })

  it('combines with the query, category and tag filters', async () => {
    vi.mocked(db.query.items.findMany).mockResolvedValueOnce([] as never)
    mockCountChain(0)

    const response = await apiRequest(
      '/v1/items?query=lego&category=toys&tag=gaming&shop=fnac.com&maxPrice=50',
    )

    expect(response.status).toBe(200)
    expect(renderFindManyWhere().params).toEqual([
      ...Array.from({ length: 4 }, () => '%lego%'),
      'toys',
      'toys',
      'gaming',
      'gaming',
      'fnac.com',
      'EUR',
      '50',
    ])
  })

  it.each<[string, string, unknown]>([
    ['minPrice=20&maxPrice=10', 'minPrice', ITEM_PRICE_RANGE_REVERSED_MESSAGE],
    ['minPrice=-1', 'minPrice', expect.stringContaining('price must be a decimal')],
    ['maxPrice=', 'maxPrice', expect.stringContaining('price must be a decimal')],
    ['maxPrice=10&currency=XYZ', 'currency', expect.stringContaining('currency must be one of')],
    ['shop=not%20a%20domain', 'shop', expect.stringContaining('valid hostname')],
  ])('returns 422 for %s', async (search, path, message) => {
    const response = await apiRequest(`/v1/items?${search}`)

    const body = (await response.json()) as {
      metadata: { issues: { path: string; message: string }[] }
    }
    expect(response.status).toBe(422)
    expect(body.metadata.issues).toEqual([expect.objectContaining({ path, message })])
    expect(vi.mocked(db.query.items.findMany)).not.toHaveBeenCalled()
  })
})

describe('GET /v1/items/tags', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('lists the tags used by catalog items, most used first, capped', async () => {
    const tags = [
      { id: TAG_ID, name: 'Gaming', slug: 'gaming' },
      { id: '00000000-0000-0000-0000-000000000081', name: 'Books', slug: 'books' },
    ]
    const chain = mockTagsChain(tags)

    const response = await apiRequest('/v1/items/tags')

    expect(response.status).toBe(200)
    expect(itemsListTagsResponseSchema.parse(await response.json()).tags).toEqual(tags)
    expect(chain.limit).toHaveBeenCalledWith(MAX_CATALOG_TAGS)
    const [mostUsedFirst] = chain.orderBy.mock.calls[0] as [SQL]
    expect(dialect.sqlToQuery(mostUsedFirst).sql).toBe('count("item_tags"."item_id") desc')
  })

  it('needs no session', async () => {
    mockTagsChain([])

    const response = await apiRequest('/v1/items/tags')

    expect(response.status).toBe(200)
    expect(vi.mocked(db.query.accessTokens.findFirst)).not.toHaveBeenCalled()
  })
})

describe('catalog items inMyListIds', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('is empty for a guest, without querying memberships', async () => {
    vi.mocked(db.query.items.findMany).mockResolvedValueOnce([ITEM_ROW] as never)
    mockCountChain(1)

    const response = await apiRequest('/v1/items')

    const body = itemsListResponseSchema.parse(await response.json())
    expect(body.items[0]?.inMyListIds).toEqual([])
    expect(vi.mocked(db.select)).toHaveBeenCalledTimes(1)
  })

  it('lists the caller lists holding each item of the page', async () => {
    mockSignedIn()
    const token = await generateTestToken(AUTH_USER.id)
    vi.mocked(db.query.items.findMany).mockResolvedValueOnce([ITEM_ROW, OTHER_ITEM_ROW] as never)
    mockCountChain(2)
    const membershipWhere = mockMembershipChain([
      { itemId: ITEM_ROW.id, listId: FIRST_LIST_ID },
      { itemId: ITEM_ROW.id, listId: SECOND_LIST_ID },
    ])

    const response = await apiRequest('/v1/items', { token })

    const body = itemsListResponseSchema.parse(await response.json())
    expect(body.items.map((item) => item.inMyListIds)).toEqual([
      [FIRST_LIST_ID, SECOND_LIST_ID],
      [],
    ])
    expect(dialect.sqlToQuery(membershipWhere.mock.calls[0]?.[0] as SQL).params).toEqual([
      ITEM_ROW.id,
      OTHER_ITEM_ROW.id,
    ])
  })

  it('treats a stale token as a guest instead of answering 401', async () => {
    const token = await generateTestToken(AUTH_USER.id)
    vi.mocked(db.query.items.findMany).mockResolvedValueOnce([ITEM_ROW] as never)
    mockCountChain(1)

    const response = await apiRequest('/v1/items', { token })

    expect(response.status).toBe(200)
    expect(itemsListResponseSchema.parse(await response.json()).items[0]?.inMyListIds).toEqual([])
  })

  it('fills inMyListIds on a single item', async () => {
    mockSignedIn()
    const token = await generateTestToken(AUTH_USER.id)
    vi.mocked(db.query.items.findFirst).mockResolvedValueOnce(ITEM_ROW)
    mockMembershipChain([{ itemId: ITEM_ROW.id, listId: FIRST_LIST_ID }])

    const response = await apiRequest(`/v1/items/${ITEM_ROW.id}`, { token })

    expect(response.status).toBe(200)
    expect(itemsGetResponseSchema.parse(await response.json()).item.inMyListIds).toEqual([
      FIRST_LIST_ID,
    ])
  })
})

describe('buildListShareCode', () => {
  it('builds 8 lowercase characters without ambiguous ones', () => {
    const codes = Array.from({ length: 200 }, () => buildListShareCode())

    for (const code of codes) expect(code).toMatch(/^[a-hjkmnp-z2-9]{8}$/)
    expect(new Set(codes).size).toBe(codes.length)
  })
})
