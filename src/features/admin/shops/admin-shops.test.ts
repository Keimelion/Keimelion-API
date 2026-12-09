import { describe, it, expect, vi, beforeEach } from 'vitest'
import { db } from '../../../db/client.js'
import { apiRequest } from '../../../shared/test/api-request.js'
import { generateTestToken, makeAccessTokenEntry } from '../../../shared/test/auth.js'
import {
  ADMIN_USER_FIXTURE as ADMIN_USER,
  makeAdminUser,
} from '../../../shared/test/fixtures/users.js'
import { logger } from '../../../shared/utils/logger.js'
import {
  adminShopsCreateResponseSchema,
  adminShopsGetResponseSchema,
  adminShopsListResponseSchema,
  adminShopsUpdateResponseSchema,
} from '@keimelion/sdk/schemas'
import { itemSources } from '../../../db/entities/item-sources/item-sources.schema.js'
import { shops } from '../../../db/entities/shops/shops.schema.js'

vi.mock('../../../shared/utils/logger.js', () => ({
  logger: {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  },
}))

const NON_ADMIN_USER = makeAdminUser({
  id: '00000000-0000-0000-0000-000000000002',
  email: 'user@example.com',
  role: 'user',
})

const SHOP_ROW = {
  id: '00000000-0000-0000-0000-000000000010',
  slug: 'amazon',
  name: 'Amazon',
  domain: 'amazon.com',
  logoUrl: null,
  isAffiliated: false,
  sortOrder: 0,
  createdAt: new Date('2024-01-01'),
  updatedAt: new Date('2024-01-01'),
}

const ACCESS_TOKEN_ENTRY = makeAccessTokenEntry(ADMIN_USER.id)

function mockAdminAuth(): void {
  vi.mocked(db.query.accessTokens.findFirst).mockResolvedValue(ACCESS_TOKEN_ENTRY)
  vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(ADMIN_USER)
}

function mockNonAdminAuth(): void {
  vi.mocked(db.query.accessTokens.findFirst).mockResolvedValue(
    makeAccessTokenEntry(NON_ADMIN_USER.id),
  )
  vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(NON_ADMIN_USER)
}

function mockFindShopById(row: unknown): void {
  vi.mocked(db.query.shops.findFirst).mockResolvedValueOnce(row as never)
}

function mockInsertShop(returnRow: unknown): void {
  vi.mocked(db.insert).mockReturnValueOnce({
    values: vi.fn().mockReturnValueOnce({
      returning: vi.fn().mockResolvedValueOnce([returnRow]),
    }),
  } as never)
}

function mockUpdateShop(returnRow: unknown): void {
  vi.mocked(db.update).mockReturnValueOnce({
    set: vi.fn().mockReturnValueOnce({
      where: vi.fn().mockReturnValueOnce({
        returning: vi.fn().mockResolvedValueOnce([returnRow]),
      }),
    }),
  } as never)
}

function mockDeleteShop(returnRow: unknown): void {
  vi.mocked(db.delete).mockReturnValueOnce({
    where: vi.fn().mockReturnValueOnce({
      returning: vi.fn().mockResolvedValueOnce([returnRow]),
    }),
  } as never)
}

function mockLockShop(row: unknown): void {
  const chain = {
    from: vi.fn().mockReturnThis(),
    where: vi.fn().mockReturnThis(),
    for: vi.fn().mockResolvedValueOnce(row === undefined ? [] : [row]),
  }
  vi.mocked(db.select).mockReturnValueOnce(chain as never)
}

function mockClearAffiliateUrls(): ReturnType<typeof vi.fn> {
  const set = vi.fn().mockReturnValueOnce({ where: vi.fn().mockResolvedValueOnce(undefined) })
  vi.mocked(db.update).mockReturnValueOnce({ set } as never)
  return set
}

function mockCountChain(total: number): void {
  const chain = {
    from: vi.fn().mockReturnThis(),
    where: vi.fn().mockResolvedValueOnce([{ count: total }]),
  }
  vi.mocked(db.select).mockReturnValueOnce(chain as never)
}

describe('POST /v1/admin/shops', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(db.query.accessTokens.findFirst).mockResolvedValue(ACCESS_TOKEN_ENTRY)
  })

  it('returns 201 with created shop when payload is valid', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()
    mockInsertShop(SHOP_ROW)

    const response = await apiRequest('/v1/admin/shops', {
      method: 'POST',
      token,
      body: {
        slug: 'amazon',
        name: 'Amazon',
        domain: 'amazon.com',
        isAffiliated: false,
        sortOrder: 0,
      },
    })

    const body = (await response.json()) as { shop: { slug: string; name: string } }
    adminShopsCreateResponseSchema.parse(body)
    expect(response.status).toBe(201)
    expect(body.shop.slug).toBe('amazon')
    expect(body.shop.name).toBe('Amazon')
  })

  it('returns 201 with domain normalized (strips www. and protocol)', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()
    mockInsertShop({ ...SHOP_ROW, domain: 'amazon.com' })

    const response = await apiRequest('/v1/admin/shops', {
      method: 'POST',
      token,
      body: {
        slug: 'amazon',
        name: 'Amazon',
        domain: 'https://www.amazon.com/some/path',
        isAffiliated: false,
      },
    })

    expect(response.status).toBe(201)
  })

  it('returns 409 when slug already exists', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()

    class PgUniqueError extends Error {
      code = '23505'
    }

    vi.mocked(db.insert).mockReturnValueOnce({
      values: vi.fn().mockReturnValueOnce({
        returning: vi.fn().mockRejectedValueOnce(new PgUniqueError('unique violation')),
      }),
    } as never)

    const response = await apiRequest('/v1/admin/shops', {
      method: 'POST',
      token,
      body: { slug: 'amazon', name: 'Amazon', isAffiliated: false },
    })

    expect(response.status).toBe(409)
  })

  it('returns 409 when domain already exists', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()

    class PgUniqueError extends Error {
      code = '23505'
    }

    vi.mocked(db.insert).mockReturnValueOnce({
      values: vi.fn().mockReturnValueOnce({
        returning: vi.fn().mockRejectedValueOnce(new PgUniqueError('unique violation')),
      }),
    } as never)

    const response = await apiRequest('/v1/admin/shops', {
      method: 'POST',
      token,
      body: { slug: 'amazon-de', name: 'Amazon DE', domain: 'amazon.com', isAffiliated: false },
    })

    expect(response.status).toBe(409)
  })

  it('returns 422 when slug fails regex validation', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()

    const response = await apiRequest('/v1/admin/shops', {
      method: 'POST',
      token,
      body: { slug: 'Invalid Slug!', name: 'Test', isAffiliated: false },
    })

    expect(response.status).toBe(422)
    const body = (await response.json()) as {
      metadata: { issues: { path: string; message: string; code: string }[] }
    }
    expect(body.metadata.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          path: 'slug',
          message: expect.stringContaining('lowercase letters, digits, and dashes') as unknown,
        }),
      ]),
    )
  })

  it('returns 422 when slug is too short', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()

    const response = await apiRequest('/v1/admin/shops', {
      method: 'POST',
      token,
      body: { slug: 'a', name: 'Test', isAffiliated: false },
    })

    expect(response.status).toBe(422)
    const body = (await response.json()) as {
      metadata: { issues: { path: string }[] }
    }
    expect(body.metadata.issues[0]?.path).toBe('slug')
  })

  it('returns 422 when logoUrl uses HTTP instead of HTTPS', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()

    const response = await apiRequest('/v1/admin/shops', {
      method: 'POST',
      token,
      body: {
        slug: 'test-shop',
        name: 'Test Shop',
        isAffiliated: false,
        logoUrl: 'http://example.com/logo.png',
      },
    })

    expect(response.status).toBe(422)
    const body = (await response.json()) as {
      metadata: { issues: { path: string; message: string }[] }
    }
    expect(body.metadata.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          path: 'logoUrl',
          message: expect.stringContaining('HTTPS') as unknown,
        }),
      ]),
    )
  })

  it('returns 422 when domain fails hostname regex', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()

    const response = await apiRequest('/v1/admin/shops', {
      method: 'POST',
      token,
      body: {
        slug: 'test-shop',
        name: 'Test Shop',
        isAffiliated: false,
        domain: 'not a valid domain!',
      },
    })

    expect(response.status).toBe(422)
    const body = (await response.json()) as {
      metadata: { issues: { path: string; message: string }[] }
    }
    expect(body.metadata.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          path: 'domain',
          message: expect.stringContaining('valid hostname') as unknown,
        }),
      ]),
    )
  })

  it('returns 422 when sortOrder exceeds 32767', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()

    const response = await apiRequest('/v1/admin/shops', {
      method: 'POST',
      token,
      body: { slug: 'test-shop', name: 'Test Shop', isAffiliated: false, sortOrder: 99999 },
    })

    expect(response.status).toBe(422)
    const body = (await response.json()) as {
      metadata: { issues: { path: string; message: string }[] }
    }
    expect(body.metadata.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          path: 'sortOrder',
          message: expect.stringContaining('at most') as unknown,
        }),
      ]),
    )
  })

  it('returns 422 when unknown field is provided (strict schema)', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()

    const response = await apiRequest('/v1/admin/shops', {
      method: 'POST',
      token,
      body: { slug: 'amazon', name: 'Amazon', isAffiliated: false, unknownField: 'value' },
    })

    expect(response.status).toBe(422)
  })

  it('returns 403 when user does not have admin role', async () => {
    const token = await generateTestToken(NON_ADMIN_USER.id)
    mockNonAdminAuth()

    const response = await apiRequest('/v1/admin/shops', {
      method: 'POST',
      token,
      body: { slug: 'amazon', name: 'Amazon', isAffiliated: false },
    })

    expect(response.status).toBe(403)
  })

  it('logs at info level on successful creation', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()
    mockInsertShop(SHOP_ROW)

    await apiRequest('/v1/admin/shops', {
      method: 'POST',
      token,
      body: { slug: 'amazon', name: 'Amazon', isAffiliated: false },
    })

    expect(vi.mocked(logger.info)).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'admin_create_shop', slug: 'amazon' }),
    )
  })
})

describe('GET /v1/admin/shops', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(db.query.accessTokens.findFirst).mockResolvedValue(ACCESS_TOKEN_ENTRY)
  })

  it('returns 200 with paginated shops', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()

    vi.mocked(db.query.shops.findMany).mockResolvedValueOnce([SHOP_ROW] as never)
    mockCountChain(1)

    const response = await apiRequest('/v1/admin/shops', { token })

    const body = (await response.json()) as {
      items: { slug: string }[]
      pagination: { total: number }
    }
    adminShopsListResponseSchema.parse(body)
    expect(response.status).toBe(200)
    expect(body.items).toHaveLength(1)
    expect(body.pagination.total).toBe(1)
    expect(body.items[0]?.slug).toBe('amazon')
  })

  it('returns shops with full admin shape', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()

    vi.mocked(db.query.shops.findMany).mockResolvedValueOnce([SHOP_ROW] as never)
    mockCountChain(1)

    const response = await apiRequest('/v1/admin/shops', { token })

    const body = (await response.json()) as { items: Record<string, unknown>[] }
    expect(response.status).toBe(200)
    const item = body.items[0]
    expect(item).toHaveProperty('id')
    expect(item).toHaveProperty('slug')
    expect(item).toHaveProperty('name')
    expect(item).toHaveProperty('domain')
    expect(item).toHaveProperty('isAffiliated')
    expect(item).toHaveProperty('sortOrder')
    expect(item).not.toHaveProperty('isActive')
    expect(item).toHaveProperty('createdAt')
    expect(item).toHaveProperty('updatedAt')
  })

  it('returns empty list when no shops exist', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()

    vi.mocked(db.query.shops.findMany).mockResolvedValueOnce([] as never)
    mockCountChain(0)

    const response = await apiRequest('/v1/admin/shops', { token })

    const body = (await response.json()) as { items: unknown[]; pagination: { total: number } }
    expect(response.status).toBe(200)
    expect(body.items).toHaveLength(0)
    expect(body.pagination.total).toBe(0)
  })

  it('filters by isAffiliated[eq]=true', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()

    const affiliatedShop = { ...SHOP_ROW, isAffiliated: true }
    vi.mocked(db.query.shops.findMany).mockResolvedValueOnce([affiliatedShop] as never)
    mockCountChain(1)

    const response = await apiRequest('/v1/admin/shops?isAffiliated%5Beq%5D=true', { token })

    expect(response.status).toBe(200)
    const body = (await response.json()) as { items: { isAffiliated: boolean }[] }
    expect(body.items[0]?.isAffiliated).toBe(true)
  })

  it('filters by domain[isNull]=false', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()

    vi.mocked(db.query.shops.findMany).mockResolvedValueOnce([SHOP_ROW] as never)
    mockCountChain(1)

    const response = await apiRequest('/v1/admin/shops?domain%5BisNull%5D=false', { token })

    expect(response.status).toBe(200)
  })

  it('filters by domain[isNull]=true', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()

    const shopNoDomain = { ...SHOP_ROW, domain: null }
    vi.mocked(db.query.shops.findMany).mockResolvedValueOnce([shopNoDomain] as never)
    mockCountChain(1)

    const response = await apiRequest('/v1/admin/shops?domain%5BisNull%5D=true', { token })

    expect(response.status).toBe(200)
  })

  it('filters by name[ilike]', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()

    vi.mocked(db.query.shops.findMany).mockResolvedValueOnce([SHOP_ROW] as never)
    mockCountChain(1)

    const response = await apiRequest('/v1/admin/shops?name%5Bilike%5D=amazon', { token })

    expect(response.status).toBe(200)
  })

  it('sorts by name:asc', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()

    vi.mocked(db.query.shops.findMany).mockResolvedValueOnce([SHOP_ROW] as never)
    mockCountChain(1)

    const response = await apiRequest('/v1/admin/shops?sort=name:asc', { token })

    expect(response.status).toBe(200)
  })

  it('returns 422 when sort field is invalid', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()

    const response = await apiRequest('/v1/admin/shops?sort=unknown:asc', { token })

    expect(response.status).toBe(422)
  })

  it('returns 422 when sort direction is invalid', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()

    const response = await apiRequest('/v1/admin/shops?sort=name:invalid', { token })

    expect(response.status).toBe(422)
  })

  it('returns 422 when bracket-syntax uses an unknown field', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()

    const response = await apiRequest('/v1/admin/shops?unknownField%5Beq%5D=foo', { token })

    expect(response.status).toBe(422)
  })

  it('returns 422 when bracket-syntax uses a disallowed operator for the field', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()

    const response = await apiRequest('/v1/admin/shops?isAffiliated%5Bilike%5D=true', { token })

    expect(response.status).toBe(422)
  })

  it('returns 422 when isAffiliated[eq] is not "true" or "false"', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()

    const response = await apiRequest('/v1/admin/shops?isAffiliated%5Beq%5D=yes', { token })

    expect(response.status).toBe(422)
  })

  it('respects pagination params', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()

    vi.mocked(db.query.shops.findMany).mockResolvedValueOnce([SHOP_ROW] as never)
    mockCountChain(5)

    const response = await apiRequest('/v1/admin/shops?page=2&limit=2', { token })

    const body = (await response.json()) as {
      pagination: { page: number; limit: number; total: number; totalPages: number }
    }
    expect(response.status).toBe(200)
    expect(body.pagination.page).toBe(2)
    expect(body.pagination.limit).toBe(2)
    expect(body.pagination.total).toBe(5)
    expect(body.pagination.totalPages).toBe(3)
  })

  it('returns 422 when page is 0', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()

    const response = await apiRequest('/v1/admin/shops?page=0', { token })

    expect(response.status).toBe(422)
  })

  it('returns 422 when limit exceeds 100', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()

    const response = await apiRequest('/v1/admin/shops?limit=101', { token })

    expect(response.status).toBe(422)
  })

  it('returns 403 when user does not have admin role', async () => {
    const token = await generateTestToken(NON_ADMIN_USER.id)
    mockNonAdminAuth()

    const response = await apiRequest('/v1/admin/shops', { token })

    expect(response.status).toBe(403)
  })

  it('returns 401 when no authorization header is provided', async () => {
    const response = await apiRequest('/v1/admin/shops')
    expect(response.status).toBe(401)
  })
})

describe('GET /v1/admin/shops/:id', () => {
  const ITEM_SOURCE_ROW = {
    id: '00000000-0000-0000-0000-000000000100',
    itemId: '00000000-0000-0000-0000-000000000200',
    shopId: SHOP_ROW.id,
    sourceUrl: 'https://amazon.com/dp/B0123',
    price: '19.99',
    currency: 'EUR',
    createdAt: new Date('2024-02-01'),
    updatedAt: new Date('2024-02-01'),
    item: { id: '00000000-0000-0000-0000-000000000200', name: 'Kindle' },
  }

  function mockFindItemSources(rows: unknown[]): void {
    vi.mocked(db.query.itemSources.findMany).mockResolvedValueOnce(rows as never)
  }

  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(db.query.accessTokens.findFirst).mockResolvedValue(ACCESS_TOKEN_ENTRY)
  })

  it('returns 200 with shop and its item sources', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()
    mockFindShopById(SHOP_ROW)
    mockFindItemSources([ITEM_SOURCE_ROW])
    mockCountChain(1)

    const response = await apiRequest(`/v1/admin/shops/${SHOP_ROW.id}`, { token })

    const body = (await response.json()) as {
      shop: { id: string; slug: string }
      items: { id: string; itemId: string; itemName: string; sourceUrl: string | null }[]
      itemsCount: number
    }
    adminShopsGetResponseSchema.parse(body)
    expect(response.status).toBe(200)
    expect(body.shop.id).toBe(SHOP_ROW.id)
    expect(body.shop.slug).toBe('amazon')
    expect(body.items).toHaveLength(1)
    expect(body.items[0]?.id).toBe(ITEM_SOURCE_ROW.id)
    expect(body.items[0]?.itemId).toBe(ITEM_SOURCE_ROW.itemId)
    expect(body.items[0]?.itemName).toBe('Kindle')
    expect(body.items[0]?.sourceUrl).toBe('https://amazon.com/dp/B0123')
    expect(body.itemsCount).toBe(1)
  })

  it('returns 200 with empty items when shop has no sources', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()
    mockFindShopById(SHOP_ROW)
    mockFindItemSources([])
    mockCountChain(0)

    const response = await apiRequest(`/v1/admin/shops/${SHOP_ROW.id}`, { token })

    const body = (await response.json()) as { items: unknown[]; itemsCount: number }
    expect(response.status).toBe(200)
    expect(body.items).toHaveLength(0)
    expect(body.itemsCount).toBe(0)
  })

  it('returns 404 when shop does not exist', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()
    mockFindShopById(undefined)

    const response = await apiRequest(`/v1/admin/shops/${SHOP_ROW.id}`, { token })

    expect(response.status).toBe(404)
  })

  it('returns 422 when id is not a UUID', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()

    const response = await apiRequest('/v1/admin/shops/not-a-uuid', { token })

    expect(response.status).toBe(422)
  })

  it('returns 422 when limit exceeds 100', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()

    const response = await apiRequest(`/v1/admin/shops/${SHOP_ROW.id}?limit=101`, { token })

    expect(response.status).toBe(422)
  })

  it('respects pagination params on the items collection', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()
    mockFindShopById(SHOP_ROW)
    mockFindItemSources([ITEM_SOURCE_ROW])
    mockCountChain(120)

    const response = await apiRequest(`/v1/admin/shops/${SHOP_ROW.id}?page=2&limit=10`, { token })

    const body = (await response.json()) as { items: unknown[]; itemsCount: number }
    expect(response.status).toBe(200)
    expect(body.items).toHaveLength(1)
    expect(body.itemsCount).toBe(120)
  })

  it('returns 403 when user does not have admin role', async () => {
    const token = await generateTestToken(NON_ADMIN_USER.id)
    mockNonAdminAuth()

    const response = await apiRequest(`/v1/admin/shops/${SHOP_ROW.id}`, { token })

    expect(response.status).toBe(403)
  })

  it('returns 401 when no authorization header is provided', async () => {
    const response = await apiRequest(`/v1/admin/shops/${SHOP_ROW.id}`)
    expect(response.status).toBe(401)
  })
})

describe('PATCH /v1/admin/shops/:id', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(db.query.accessTokens.findFirst).mockResolvedValue(ACCESS_TOKEN_ENTRY)
  })

  it('returns 200 with updated shop when patching name', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()

    mockFindShopById(SHOP_ROW)
    const updatedRow = { ...SHOP_ROW, name: 'Amazon Updated' }
    mockUpdateShop(updatedRow)

    const response = await apiRequest(`/v1/admin/shops/${SHOP_ROW.id}`, {
      method: 'PATCH',
      token,
      body: { name: 'Amazon Updated' },
    })

    const body = (await response.json()) as { shop: { name: string } }
    adminShopsUpdateResponseSchema.parse(body)
    expect(response.status).toBe(200)
    expect(body.shop.name).toBe('Amazon Updated')
  })

  it('returns 404 when shop does not exist', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()

    mockFindShopById(undefined)

    const response = await apiRequest(`/v1/admin/shops/${SHOP_ROW.id}`, {
      method: 'PATCH',
      token,
      body: { name: 'New Name' },
    })

    expect(response.status).toBe(404)
  })

  it('returns 200 without hitting update when patch body is empty', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()

    mockFindShopById(SHOP_ROW)

    const response = await apiRequest(`/v1/admin/shops/${SHOP_ROW.id}`, {
      method: 'PATCH',
      token,
      body: {},
    })

    expect(response.status).toBe(200)
    expect(vi.mocked(db.update)).not.toHaveBeenCalled()
    expect(vi.mocked(logger.info)).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'admin_update_shop', changes: {} }),
    )
  })

  it('returns 409 when patching slug to a duplicate', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()

    mockFindShopById(SHOP_ROW)

    class PgUniqueError extends Error {
      code = '23505'
    }

    vi.mocked(db.update).mockReturnValueOnce({
      set: vi.fn().mockReturnValueOnce({
        where: vi.fn().mockReturnValueOnce({
          returning: vi.fn().mockRejectedValueOnce(new PgUniqueError('unique violation')),
        }),
      }),
    } as never)

    const response = await apiRequest(`/v1/admin/shops/${SHOP_ROW.id}`, {
      method: 'PATCH',
      token,
      body: { slug: 'existing-slug' },
    })

    expect(response.status).toBe(409)
  })

  it('returns 409 when patching domain to a duplicate', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()

    mockFindShopById(SHOP_ROW)

    class PgUniqueError extends Error {
      code = '23505'
    }

    vi.mocked(db.update).mockReturnValueOnce({
      set: vi.fn().mockReturnValueOnce({
        where: vi.fn().mockReturnValueOnce({
          returning: vi.fn().mockRejectedValueOnce(new PgUniqueError('unique violation')),
        }),
      }),
    } as never)

    const response = await apiRequest(`/v1/admin/shops/${SHOP_ROW.id}`, {
      method: 'PATCH',
      token,
      body: { domain: 'existing.com' },
    })

    expect(response.status).toBe(409)
  })

  it('returns 422 when id is not a UUID', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()

    const response = await apiRequest('/v1/admin/shops/not-a-uuid', {
      method: 'PATCH',
      token,
      body: { name: 'Test' },
    })

    expect(response.status).toBe(422)
  })

  it('returns 422 when unknown field is provided (strict schema)', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()

    const response = await apiRequest(`/v1/admin/shops/${SHOP_ROW.id}`, {
      method: 'PATCH',
      token,
      body: { unknownField: 'value' },
    })

    expect(response.status).toBe(422)
  })

  it('returns 403 when user does not have admin role', async () => {
    const token = await generateTestToken(NON_ADMIN_USER.id)
    mockNonAdminAuth()

    const response = await apiRequest(`/v1/admin/shops/${SHOP_ROW.id}`, {
      method: 'PATCH',
      token,
      body: { name: 'Test' },
    })

    expect(response.status).toBe(403)
  })

  it('clears the affiliate URLs of the shop sources in the same transaction when set to non-affiliated', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()

    mockFindShopById({ ...SHOP_ROW, isAffiliated: true })
    mockUpdateShop({ ...SHOP_ROW, isAffiliated: false })
    const set = mockClearAffiliateUrls()

    const response = await apiRequest(`/v1/admin/shops/${SHOP_ROW.id}`, {
      method: 'PATCH',
      token,
      body: { isAffiliated: false },
    })

    expect(response.status).toBe(200)
    expect(vi.mocked(db.transaction)).toHaveBeenCalledOnce()
    expect(vi.mocked(db.update).mock.calls.map(([table]) => table)).toEqual([shops, itemSources])
    expect(set).toHaveBeenCalledWith({ affiliateUrl: null })
  })

  it('keeps the affiliate URLs when the shop is set to affiliated, so the job regenerates them', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()

    mockFindShopById(SHOP_ROW)
    mockUpdateShop({ ...SHOP_ROW, isAffiliated: true })

    const response = await apiRequest(`/v1/admin/shops/${SHOP_ROW.id}`, {
      method: 'PATCH',
      token,
      body: { isAffiliated: true },
    })

    expect(response.status).toBe(200)
    expect(vi.mocked(db.update)).toHaveBeenCalledOnce()
    expect(vi.mocked(db.update)).toHaveBeenCalledWith(shops)
  })

  it('clears the affiliate URLs in the same transaction when the slug changes', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()

    mockFindShopById({ ...SHOP_ROW, isAffiliated: true })
    mockUpdateShop({ ...SHOP_ROW, isAffiliated: true, slug: 'amazon-renamed' })
    const set = mockClearAffiliateUrls()

    const response = await apiRequest(`/v1/admin/shops/${SHOP_ROW.id}`, {
      method: 'PATCH',
      token,
      body: { slug: 'amazon-renamed' },
    })

    expect(response.status).toBe(200)
    expect(vi.mocked(db.transaction)).toHaveBeenCalledOnce()
    expect(vi.mocked(db.update).mock.calls.map(([table]) => table)).toEqual([shops, itemSources])
    expect(set).toHaveBeenCalledWith({ affiliateUrl: null })
  })

  it('keeps the affiliate URLs when the patch repeats the current slug', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()

    mockFindShopById(SHOP_ROW)
    mockUpdateShop({ ...SHOP_ROW, name: 'Renamed' })

    const response = await apiRequest(`/v1/admin/shops/${SHOP_ROW.id}`, {
      method: 'PATCH',
      token,
      body: { slug: SHOP_ROW.slug, name: 'Renamed' },
    })

    expect(response.status).toBe(200)
    expect(vi.mocked(db.update)).not.toHaveBeenCalledWith(itemSources)
  })

  it('does not touch the affiliate URLs when the patch leaves isAffiliated out', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()

    mockFindShopById(SHOP_ROW)
    mockUpdateShop({ ...SHOP_ROW, name: 'Renamed' })

    const response = await apiRequest(`/v1/admin/shops/${SHOP_ROW.id}`, {
      method: 'PATCH',
      token,
      body: { name: 'Renamed' },
    })

    expect(response.status).toBe(200)
    expect(vi.mocked(db.update)).not.toHaveBeenCalledWith(itemSources)
  })

  it('logs at info level with changes diff on successful update', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()

    mockFindShopById(SHOP_ROW)
    mockUpdateShop({ ...SHOP_ROW, sortOrder: 10 })

    await apiRequest(`/v1/admin/shops/${SHOP_ROW.id}`, {
      method: 'PATCH',
      token,
      body: { sortOrder: 10 },
    })

    expect(vi.mocked(logger.info)).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'admin_update_shop', slug: 'amazon' }),
    )
  })
})

describe('DELETE /v1/admin/shops/:id', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(db.query.accessTokens.findFirst).mockResolvedValue(ACCESS_TOKEN_ENTRY)
  })

  it('returns 204 and deletes the shop', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()

    mockLockShop(SHOP_ROW)
    mockClearAffiliateUrls()
    mockDeleteShop(SHOP_ROW)

    const response = await apiRequest(`/v1/admin/shops/${SHOP_ROW.id}`, {
      method: 'DELETE',
      token,
    })

    expect(response.status).toBe(204)
    expect(vi.mocked(db.delete)).toHaveBeenCalledWith(shops)
  })

  it('clears the affiliate URLs of the shop sources in the delete transaction', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()

    mockLockShop(SHOP_ROW)
    const set = mockClearAffiliateUrls()
    mockDeleteShop(SHOP_ROW)

    const response = await apiRequest(`/v1/admin/shops/${SHOP_ROW.id}`, {
      method: 'DELETE',
      token,
    })

    expect(response.status).toBe(204)
    expect(vi.mocked(db.transaction)).toHaveBeenCalledOnce()
    expect(vi.mocked(db.update)).toHaveBeenCalledWith(itemSources)
    expect(set).toHaveBeenCalledWith({ affiliateUrl: null })
  })

  it('returns 404 when shop does not exist', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()

    mockLockShop(undefined)

    const response = await apiRequest(`/v1/admin/shops/${SHOP_ROW.id}`, {
      method: 'DELETE',
      token,
    })

    expect(response.status).toBe(404)
    expect(vi.mocked(db.update)).not.toHaveBeenCalled()
    expect(vi.mocked(db.delete)).not.toHaveBeenCalled()
  })

  it('returns 422 when id is not a UUID', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()

    const response = await apiRequest('/v1/admin/shops/not-a-uuid', {
      method: 'DELETE',
      token,
    })

    expect(response.status).toBe(422)
  })

  it('returns 403 when user does not have admin role', async () => {
    const token = await generateTestToken(NON_ADMIN_USER.id)
    mockNonAdminAuth()

    const response = await apiRequest(`/v1/admin/shops/${SHOP_ROW.id}`, {
      method: 'DELETE',
      token,
    })

    expect(response.status).toBe(403)
  })

  it('returns 401 when no authorization header is provided', async () => {
    const response = await apiRequest(`/v1/admin/shops/${SHOP_ROW.id}`, {
      method: 'DELETE',
    })

    expect(response.status).toBe(401)
  })

  it('logs at warn level on successful delete', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()

    mockLockShop(SHOP_ROW)
    mockClearAffiliateUrls()
    mockDeleteShop(SHOP_ROW)

    await apiRequest(`/v1/admin/shops/${SHOP_ROW.id}`, {
      method: 'DELETE',
      token,
    })

    expect(vi.mocked(logger.warn)).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'admin_delete_shop', slug: 'amazon' }),
    )
  })
})
