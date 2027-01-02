import { describe, it, expect, vi, beforeEach } from 'vitest'
import { PgDialect } from 'drizzle-orm/pg-core'
import type { SQL } from 'drizzle-orm'
import { db } from '../../../db/client.js'
import { apiRequest } from '../../../shared/test/api-request.js'
import { generateTestToken, makeAccessTokenEntry } from '../../../shared/test/auth.js'
import {
  ADMIN_USER_FIXTURE as ADMIN_USER,
  makeAdminUser,
} from '../../../shared/test/fixtures/users.js'
import { logger } from '../../../shared/utils/logger.js'
import {
  adminCategoriesCreateResponseSchema,
  adminCategoriesGetResponseSchema,
  adminCategoriesListResponseSchema,
  adminCategoriesUpdateResponseSchema,
} from '@keimelion/sdk/schemas'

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

const ROOT_CATEGORY = {
  id: '00000000-0000-0000-0000-000000000010',
  parentId: null,
  slug: 'electronics',
  depth: 0,
  sortOrder: null,
  createdAt: new Date('2024-01-01'),
  updatedAt: new Date('2024-01-01'),
}

const ROOT_CATEGORY_TRANSLATIONS = [
  { categoryId: ROOT_CATEGORY.id, locale: 'fr' as const, name: 'Électronique' },
  { categoryId: ROOT_CATEGORY.id, locale: 'en' as const, name: 'Electronics' },
]

const ROOT_CATEGORY_WITH_TRANSLATIONS = {
  ...ROOT_CATEGORY,
  translations: ROOT_CATEGORY_TRANSLATIONS,
}

const CHILD_CATEGORY = {
  ...ROOT_CATEGORY,
  id: '00000000-0000-0000-0000-000000000011',
  parentId: ROOT_CATEGORY.id,
  slug: 'smartphones',
  depth: 1,
}

const CHILD_CATEGORY_WITH_TRANSLATIONS = {
  ...CHILD_CATEGORY,
  translations: [
    { categoryId: CHILD_CATEGORY.id, locale: 'fr' as const, name: 'Téléphones' },
    { categoryId: CHILD_CATEGORY.id, locale: 'en' as const, name: 'Smartphones' },
  ],
}

const GRANDCHILD_CATEGORY = {
  ...ROOT_CATEGORY,
  id: '00000000-0000-0000-0000-000000000012',
  parentId: CHILD_CATEGORY.id,
  slug: 'android',
  depth: 2,
}

const GRANDCHILD_CATEGORY_WITH_TRANSLATIONS = {
  ...GRANDCHILD_CATEGORY,
  translations: [{ categoryId: GRANDCHILD_CATEGORY.id, locale: 'en' as const, name: 'Android' }],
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

function mockFindCategoryById(row: unknown): void {
  vi.mocked(db.query.categories.findFirst).mockResolvedValueOnce(row as never)
}

function buildInsertCategoryChain(returnRow: unknown): unknown {
  return {
    values: vi.fn().mockReturnValueOnce({
      returning: vi.fn().mockResolvedValueOnce([returnRow]),
    }),
  }
}

function buildInsertTranslationChain(): unknown {
  return {
    values: vi.fn().mockReturnValueOnce({
      onConflictDoUpdate: vi.fn().mockResolvedValueOnce([]),
    }),
  }
}

function mockInsertCategoryTransaction(returnRow: unknown): void {
  vi.mocked(db.transaction).mockImplementationOnce(async (callback) => {
    const tx = {
      insert: vi
        .fn()
        .mockReturnValueOnce(buildInsertCategoryChain(returnRow))
        .mockReturnValueOnce(buildInsertTranslationChain())
        .mockReturnValueOnce(buildInsertTranslationChain()),
    }
    return callback(tx as never)
  })
}

function mockInsertCategoryTransactionUniqueViolation(): void {
  const error = Object.assign(new Error('duplicate key value violates unique constraint'), {
    code: '23505',
  })
  vi.mocked(db.transaction).mockImplementationOnce(async (callback) => {
    const tx = {
      insert: vi.fn().mockReturnValueOnce({
        values: vi.fn().mockReturnValueOnce({
          returning: vi.fn().mockRejectedValueOnce(error),
        }),
      }),
    }
    return callback(tx as never)
  })
}

function mockUpdateTransaction(options: {
  updatedRow?: unknown
  translationUpserts?: number
  findInsideTx?: unknown
}): void {
  vi.mocked(db.transaction).mockImplementationOnce(async (callback) => {
    const upsertCount = options.translationUpserts ?? 0
    const insertMock = vi.fn()
    for (let i = 0; i < upsertCount; i++) {
      insertMock.mockReturnValueOnce(buildInsertTranslationChain())
    }

    const updateMock =
      options.updatedRow === undefined
        ? vi.fn()
        : vi.fn().mockReturnValueOnce({
            set: vi.fn().mockReturnValueOnce({
              where: vi.fn().mockReturnValueOnce({
                returning: vi.fn().mockResolvedValueOnce([options.updatedRow]),
              }),
            }),
          })

    const tx = {
      insert: insertMock,
      update: updateMock,
      query: {
        categories: {
          findFirst: vi.fn().mockResolvedValueOnce(options.findInsideTx),
        },
      },
    }
    return callback(tx as never)
  })
}

function mockUpdateTransactionUniqueViolation(): void {
  const error = Object.assign(new Error('duplicate key value violates unique constraint'), {
    code: '23505',
  })
  vi.mocked(db.transaction).mockImplementationOnce(async (callback) => {
    const tx = {
      insert: vi.fn(),
      update: vi.fn().mockReturnValueOnce({
        set: vi.fn().mockReturnValueOnce({
          where: vi.fn().mockReturnValueOnce({
            returning: vi.fn().mockRejectedValueOnce(error),
          }),
        }),
      }),
      query: {
        categories: {
          findFirst: vi.fn(),
        },
      },
    }
    return callback(tx as never)
  })
}

function mockDeleteCategory(returnRow: unknown): void {
  vi.mocked(db.delete).mockReturnValueOnce({
    where: vi.fn().mockReturnValueOnce({
      returning: vi.fn().mockResolvedValueOnce([returnRow]),
    }),
  } as never)
}

function mockFindCategoryByIdWithTranslations(row: unknown): void {
  vi.mocked(db.query.categories.findFirst).mockResolvedValueOnce(row as never)
}

describe('POST /v1/admin/categories', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(db.query.accessTokens.findFirst).mockResolvedValue(ACCESS_TOKEN_ENTRY)
  })

  it('returns 201 with created root category including translations dict', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()
    mockInsertCategoryTransaction(ROOT_CATEGORY)
    mockFindCategoryByIdWithTranslations(ROOT_CATEGORY_WITH_TRANSLATIONS)

    const response = await apiRequest('/v1/admin/categories', {
      method: 'POST',
      token,
      body: { name: { fr: 'Électronique', en: 'Electronics' }, slug: 'electronics' },
    })

    const body = (await response.json()) as {
      category: {
        slug: string
        depth: number
        parentId: string | null
        translations: Record<string, string>
      }
    }
    adminCategoriesCreateResponseSchema.parse(body)
    expect(response.status).toBe(201)
    expect(body.category.slug).toBe('electronics')
    expect(body.category.depth).toBe(0)
    expect(body.category.parentId).toBeNull()
    expect(body.category.translations).toEqual({ fr: 'Électronique', en: 'Electronics' })
  })

  it('returns 201 with child category whose depth is parent.depth + 1', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()
    mockFindCategoryById(ROOT_CATEGORY)
    mockInsertCategoryTransaction(CHILD_CATEGORY)
    mockFindCategoryByIdWithTranslations(CHILD_CATEGORY_WITH_TRANSLATIONS)

    const response = await apiRequest('/v1/admin/categories', {
      method: 'POST',
      token,
      body: {
        name: { fr: 'Téléphones', en: 'Smartphones' },
        slug: 'smartphones',
        parentId: ROOT_CATEGORY.id,
      },
    })

    const body = (await response.json()) as { category: { depth: number; parentId: string } }
    expect(response.status).toBe(201)
    expect(body.category.depth).toBe(1)
    expect(body.category.parentId).toBe(ROOT_CATEGORY.id)
  })

  it('returns 404 with CATEGORY_NOT_FOUND when parent does not exist', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()
    mockFindCategoryById(undefined)

    const response = await apiRequest('/v1/admin/categories', {
      method: 'POST',
      token,
      body: {
        name: { fr: 'Orphelin', en: 'Orphan' },
        slug: 'orphan',
        parentId: '00000000-0000-0000-0000-0000000000ff',
      },
    })

    const body = (await response.json()) as { code: string }
    expect(response.status).toBe(404)
    expect(body.code).toBe('CATEGORY_NOT_FOUND')
  })

  it('returns 422 with CATEGORY_MAX_DEPTH_EXCEEDED when parent is at depth 2', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()
    mockFindCategoryById(GRANDCHILD_CATEGORY)

    const response = await apiRequest('/v1/admin/categories', {
      method: 'POST',
      token,
      body: {
        name: { fr: 'Trop profond', en: 'Too deep' },
        slug: 'too-deep',
        parentId: GRANDCHILD_CATEGORY.id,
      },
    })

    const body = (await response.json()) as { code: string; message: string }
    expect(response.status).toBe(422)
    expect(body.code).toBe('CATEGORY_MAX_DEPTH_EXCEEDED')
    expect(body.message).toContain('3 levels')
  })

  it('returns 409 with CONFLICT when slug already exists', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()
    mockInsertCategoryTransactionUniqueViolation()

    const response = await apiRequest('/v1/admin/categories', {
      method: 'POST',
      token,
      body: { name: { fr: 'Doublon', en: 'Duplicate' }, slug: 'duplicate' },
    })

    const body = (await response.json()) as { code: string }
    expect(response.status).toBe(409)
    expect(body.code).toBe('CONFLICT')
  })

  it('returns 422 when slug fails kebab-case validation', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()

    const response = await apiRequest('/v1/admin/categories', {
      method: 'POST',
      token,
      body: { name: { fr: 'Mauvais slug', en: 'Bad slug' }, slug: 'Bad Slug!' },
    })

    expect(response.status).toBe(422)
  })

  it('returns 422 when name.fr is empty', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()

    const response = await apiRequest('/v1/admin/categories', {
      method: 'POST',
      token,
      body: { name: { fr: '', en: 'Ok' }, slug: 'ok' },
    })

    expect(response.status).toBe(422)
  })

  it('returns 422 when name.en is missing (both locales required on create)', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()

    const response = await apiRequest('/v1/admin/categories', {
      method: 'POST',
      token,
      body: { name: { fr: 'Seulement FR' }, slug: 'only-fr' },
    })

    expect(response.status).toBe(422)
  })

  it('returns 422 when parentId is not a UUID', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()

    const response = await apiRequest('/v1/admin/categories', {
      method: 'POST',
      token,
      body: {
        name: { fr: 'Mauvais parent', en: 'Bad parent' },
        slug: 'bad-parent',
        parentId: 'not-a-uuid',
      },
    })

    expect(response.status).toBe(422)
  })

  it('returns 422 on unknown field (strict schema)', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()

    const response = await apiRequest('/v1/admin/categories', {
      method: 'POST',
      token,
      body: { name: { fr: 'X', en: 'X' }, slug: 'x', unknownField: 'nope' },
    })

    expect(response.status).toBe(422)
  })

  it('returns 403 when user is not admin', async () => {
    const token = await generateTestToken(NON_ADMIN_USER.id)
    mockNonAdminAuth()

    const response = await apiRequest('/v1/admin/categories', {
      method: 'POST',
      token,
      body: { name: { fr: 'Non', en: 'Nope' }, slug: 'nope' },
    })

    expect(response.status).toBe(403)
  })

  it('returns 401 when not authenticated', async () => {
    const response = await apiRequest('/v1/admin/categories', {
      method: 'POST',
      body: { name: { fr: 'X', en: 'X' }, slug: 'x' },
    })

    expect(response.status).toBe(401)
  })

  it('logs at info level on successful creation', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()
    mockInsertCategoryTransaction(ROOT_CATEGORY)
    mockFindCategoryByIdWithTranslations(ROOT_CATEGORY_WITH_TRANSLATIONS)

    await apiRequest('/v1/admin/categories', {
      method: 'POST',
      token,
      body: { name: { fr: 'Électronique', en: 'Electronics' }, slug: 'electronics' },
    })

    expect(vi.mocked(logger.info)).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'admin_create_category', slug: 'electronics' }),
    )
  })
})

describe('GET /v1/admin/categories', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(db.query.accessTokens.findFirst).mockResolvedValue(ACCESS_TOKEN_ENTRY)
  })

  it('returns 200 with every category and their translations dict in a flat list', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()
    vi.mocked(db.query.categories.findMany).mockResolvedValueOnce([
      ROOT_CATEGORY_WITH_TRANSLATIONS,
      CHILD_CATEGORY_WITH_TRANSLATIONS,
      GRANDCHILD_CATEGORY_WITH_TRANSLATIONS,
    ] as never)

    const response = await apiRequest('/v1/admin/categories', { token })

    const body = (await response.json()) as {
      items: { slug: string; translations: Record<string, string> }[]
      pagination?: unknown
    }
    adminCategoriesListResponseSchema.parse(body)
    expect(response.status).toBe(200)
    expect(body.items).toHaveLength(3)
    expect(body.items.map((item) => item.slug)).toEqual(['electronics', 'smartphones', 'android'])
    expect(body.items[0]?.translations).toEqual({ fr: 'Électronique', en: 'Electronics' })
    expect(body.pagination).toBeUndefined()
  })

  it('returns an EN-only translations dict when the row only has an English translation', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()
    vi.mocked(db.query.categories.findMany).mockResolvedValueOnce([
      GRANDCHILD_CATEGORY_WITH_TRANSLATIONS,
    ] as never)

    const response = await apiRequest('/v1/admin/categories', { token })

    const body = (await response.json()) as {
      items: { translations: Record<string, string> }[]
    }
    expect(response.status).toBe(200)
    expect(body.items[0]?.translations).toEqual({ en: 'Android' })
  })

  it('returns 403 when user is not admin', async () => {
    const token = await generateTestToken(NON_ADMIN_USER.id)
    mockNonAdminAuth()

    const response = await apiRequest('/v1/admin/categories', { token })
    expect(response.status).toBe(403)
  })

  it('returns 401 when not authenticated', async () => {
    const response = await apiRequest('/v1/admin/categories')
    expect(response.status).toBe(401)
  })
})

describe('GET /v1/admin/categories/:id', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(db.query.accessTokens.findFirst).mockResolvedValue(ACCESS_TOKEN_ENTRY)
  })

  it('returns 200 with category and full translations dict when found', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()
    mockFindCategoryByIdWithTranslations(ROOT_CATEGORY_WITH_TRANSLATIONS)

    const response = await apiRequest(`/v1/admin/categories/${ROOT_CATEGORY.id}`, { token })

    const body = (await response.json()) as {
      category: { id: string; translations: Record<string, string> }
    }
    adminCategoriesGetResponseSchema.parse(body)
    expect(response.status).toBe(200)
    expect(body.category.id).toBe(ROOT_CATEGORY.id)
    expect(body.category.translations).toEqual({ fr: 'Électronique', en: 'Electronics' })
  })

  it('returns 404 with CATEGORY_NOT_FOUND when category does not exist', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()
    mockFindCategoryByIdWithTranslations(undefined)

    const response = await apiRequest(`/v1/admin/categories/${ROOT_CATEGORY.id}`, { token })

    const body = (await response.json()) as { code: string }
    expect(response.status).toBe(404)
    expect(body.code).toBe('CATEGORY_NOT_FOUND')
  })

  it('returns 422 when id is not a UUID', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()

    const response = await apiRequest('/v1/admin/categories/not-a-uuid', { token })
    expect(response.status).toBe(422)
  })

  it('returns 401 when not authenticated', async () => {
    const response = await apiRequest(`/v1/admin/categories/${ROOT_CATEGORY.id}`)
    expect(response.status).toBe(401)
  })
})

describe('PATCH /v1/admin/categories/:id', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(db.query.accessTokens.findFirst).mockResolvedValue(ACCESS_TOKEN_ENTRY)
  })

  it('returns 200 when patching only the French translation', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()
    mockFindCategoryById(ROOT_CATEGORY)
    mockUpdateTransaction({
      translationUpserts: 1,
      findInsideTx: ROOT_CATEGORY,
    })
    mockFindCategoryByIdWithTranslations({
      ...ROOT_CATEGORY,
      translations: [
        { categoryId: ROOT_CATEGORY.id, locale: 'fr' as const, name: 'Électronique mise à jour' },
        { categoryId: ROOT_CATEGORY.id, locale: 'en' as const, name: 'Electronics' },
      ],
    })

    const response = await apiRequest(`/v1/admin/categories/${ROOT_CATEGORY.id}`, {
      method: 'PATCH',
      token,
      body: { name: { fr: 'Électronique mise à jour' } },
    })

    const body = (await response.json()) as {
      category: { translations: Record<string, string> }
    }
    adminCategoriesUpdateResponseSchema.parse(body)
    expect(response.status).toBe(200)
    expect(body.category.translations.fr).toBe('Électronique mise à jour')
    expect(body.category.translations.en).toBe('Electronics')
  })

  it('returns 200 when patching only the slug', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()
    mockFindCategoryById(ROOT_CATEGORY)
    mockUpdateTransaction({
      updatedRow: { ...ROOT_CATEGORY, slug: 'electronics-new' },
      findInsideTx: { ...ROOT_CATEGORY, slug: 'electronics-new' },
    })
    mockFindCategoryByIdWithTranslations({
      ...ROOT_CATEGORY,
      slug: 'electronics-new',
      translations: ROOT_CATEGORY_TRANSLATIONS,
    })

    const response = await apiRequest(`/v1/admin/categories/${ROOT_CATEGORY.id}`, {
      method: 'PATCH',
      token,
      body: { slug: 'electronics-new' },
    })

    const body = (await response.json()) as { category: { slug: string } }
    expect(response.status).toBe(200)
    expect(body.category.slug).toBe('electronics-new')
  })

  it('returns 404 when category not found', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()
    mockFindCategoryById(undefined)

    const response = await apiRequest(`/v1/admin/categories/${ROOT_CATEGORY.id}`, {
      method: 'PATCH',
      token,
      body: { name: { fr: 'Non' } },
    })

    expect(response.status).toBe(404)
  })

  it('returns 409 CONFLICT when patching slug collides', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()
    mockFindCategoryById(ROOT_CATEGORY)
    mockUpdateTransactionUniqueViolation()

    const response = await apiRequest(`/v1/admin/categories/${ROOT_CATEGORY.id}`, {
      method: 'PATCH',
      token,
      body: { slug: 'duplicate' },
    })

    const body = (await response.json()) as { code: string }
    expect(response.status).toBe(409)
    expect(body.code).toBe('CONFLICT')
  })

  it('returns 422 CATEGORY_CYCLE_DETECTED when parentId equals the id itself', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()
    mockFindCategoryById(ROOT_CATEGORY)

    const response = await apiRequest(`/v1/admin/categories/${ROOT_CATEGORY.id}`, {
      method: 'PATCH',
      token,
      body: { parentId: ROOT_CATEGORY.id },
    })

    const body = (await response.json()) as { code: string }
    expect(response.status).toBe(422)
    expect(body.code).toBe('CATEGORY_CYCLE_DETECTED')
  })

  it('returns 422 CATEGORY_CYCLE_DETECTED when parentId is a descendant', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()
    mockFindCategoryById(ROOT_CATEGORY)
    mockFindCategoryById(CHILD_CATEGORY)
    mockFindCategoryById(ROOT_CATEGORY)

    const response = await apiRequest(`/v1/admin/categories/${ROOT_CATEGORY.id}`, {
      method: 'PATCH',
      token,
      body: { parentId: CHILD_CATEGORY.id },
    })

    const body = (await response.json()) as { code: string }
    expect(response.status).toBe(422)
    expect(body.code).toBe('CATEGORY_CYCLE_DETECTED')
  })

  it('returns 404 CATEGORY_NOT_FOUND when new parent does not exist', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()
    mockFindCategoryById(ROOT_CATEGORY)
    mockFindCategoryById(undefined)

    const response = await apiRequest(`/v1/admin/categories/${ROOT_CATEGORY.id}`, {
      method: 'PATCH',
      token,
      body: { parentId: '00000000-0000-0000-0000-0000000000ff' },
    })

    const body = (await response.json()) as { code: string }
    expect(response.status).toBe(404)
    expect(body.code).toBe('CATEGORY_NOT_FOUND')
  })

  it('returns 422 when id is not a UUID', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()

    const response = await apiRequest('/v1/admin/categories/not-a-uuid', {
      method: 'PATCH',
      token,
      body: { name: { fr: 'X' } },
    })

    expect(response.status).toBe(422)
  })

  it('returns 422 when name is an empty translations dict', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()

    const response = await apiRequest(`/v1/admin/categories/${ROOT_CATEGORY.id}`, {
      method: 'PATCH',
      token,
      body: { name: {} },
    })

    expect(response.status).toBe(422)
  })

  it('returns 422 on unknown field (strict schema)', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()

    const response = await apiRequest(`/v1/admin/categories/${ROOT_CATEGORY.id}`, {
      method: 'PATCH',
      token,
      body: { unknownField: 'value' },
    })

    expect(response.status).toBe(422)
  })

  it('returns 403 when user is not admin', async () => {
    const token = await generateTestToken(NON_ADMIN_USER.id)
    mockNonAdminAuth()

    const response = await apiRequest(`/v1/admin/categories/${ROOT_CATEGORY.id}`, {
      method: 'PATCH',
      token,
      body: { name: { fr: 'X' } },
    })

    expect(response.status).toBe(403)
  })
})

describe('PATCH /v1/admin/categories/:id sortOrder', () => {
  const ORDERED_CHILD = { ...CHILD_CATEGORY, sortOrder: 2 }

  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(db.query.accessTokens.findFirst).mockResolvedValue(ACCESS_TOKEN_ENTRY)
  })

  function mockParentChangeTransaction(): ReturnType<typeof vi.fn> {
    const set = vi.fn().mockReturnValue({
      where: vi.fn().mockReturnValue({ returning: vi.fn().mockResolvedValue([ORDERED_CHILD]) }),
    })
    vi.mocked(db.transaction).mockImplementationOnce(async (callback) =>
      callback({ update: vi.fn().mockReturnValue({ set }) } as never),
    )
    return set
  }

  it('resets the sortOrder when the category moves to another parent', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()
    mockFindCategoryById(ORDERED_CHILD)
    vi.mocked(db.query.categories.findMany).mockResolvedValueOnce([])
    const set = mockParentChangeTransaction()
    mockFindCategoryByIdWithTranslations({
      ...CHILD_CATEGORY_WITH_TRANSLATIONS,
      parentId: null,
      depth: 0,
    })

    const response = await apiRequest(`/v1/admin/categories/${CHILD_CATEGORY.id}`, {
      method: 'PATCH',
      token,
      body: { parentId: null },
    })

    const body = adminCategoriesUpdateResponseSchema.parse(await response.json())
    expect(response.status).toBe(200)
    expect(body.category.sortOrder).toBeNull()
    expect(set).toHaveBeenCalledWith({ parentId: null, depth: 0, sortOrder: null })
  })

  it('keeps the sortOrder when the request repeats the current parent', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()
    mockFindCategoryById(ORDERED_CHILD)
    mockFindCategoryById(ROOT_CATEGORY)
    vi.mocked(db.query.categories.findMany).mockResolvedValueOnce([])
    const set = mockParentChangeTransaction()
    mockFindCategoryByIdWithTranslations({ ...CHILD_CATEGORY_WITH_TRANSLATIONS, sortOrder: 2 })

    const response = await apiRequest(`/v1/admin/categories/${CHILD_CATEGORY.id}`, {
      method: 'PATCH',
      token,
      body: { parentId: ROOT_CATEGORY.id },
    })

    const body = adminCategoriesUpdateResponseSchema.parse(await response.json())
    expect(response.status).toBe(200)
    expect(body.category.sortOrder).toBe(2)
    expect(set).toHaveBeenCalledWith({ parentId: ROOT_CATEGORY.id, depth: 1 })
  })
})

describe('PUT /v1/admin/categories/order', () => {
  const FIRST_ID = CHILD_CATEGORY.id
  const SECOND_ID = '00000000-0000-0000-0000-000000000013'
  const PATH = '/v1/admin/categories/order'

  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(db.query.accessTokens.findFirst).mockResolvedValue(ACCESS_TOKEN_ENTRY)
  })

  interface ReorderTransactionMocks {
    siblingsWhere: ReturnType<typeof vi.fn>
    lock: ReturnType<typeof vi.fn>
    update: ReturnType<typeof vi.fn>
    set: ReturnType<typeof vi.fn>
  }

  function mockReorderTransaction(siblingIds: string[]): ReorderTransactionMocks {
    const lock = vi.fn().mockResolvedValue(siblingIds.map((id) => ({ id })))
    const siblingsWhere = vi.fn().mockReturnValue({ for: lock })
    const set = vi.fn().mockReturnValue({ where: vi.fn().mockResolvedValue(undefined) })
    const update = vi.fn().mockReturnValue({ set })
    const select = vi.fn().mockReturnValue({
      from: vi.fn().mockReturnValue({ where: siblingsWhere }),
    })
    vi.mocked(db.transaction).mockImplementationOnce(async (callback) =>
      callback({ select, update } as never),
    )
    return { siblingsWhere, lock, update, set }
  }

  function toQuery(mock: ReturnType<typeof vi.fn>): { sql: string; params: unknown[] } {
    return new PgDialect().sqlToQuery(mock.mock.calls[0]?.[0] as SQL)
  }

  it('returns 204, locks the siblings and stores each position in one statement', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()
    const { siblingsWhere, lock, update, set } = mockReorderTransaction([FIRST_ID, SECOND_ID])

    const response = await apiRequest(PATH, {
      method: 'PUT',
      token,
      body: { parentId: ROOT_CATEGORY.id, categoryIds: [SECOND_ID, FIRST_ID] },
    })

    expect(response.status).toBe(204)
    expect(toQuery(siblingsWhere)).toMatchObject({
      sql: '"categories"."parent_id" = $1',
      params: [ROOT_CATEGORY.id],
    })
    expect(lock).toHaveBeenCalledWith('no key update')
    expect(update).toHaveBeenCalledTimes(1)
    const { sortOrder } = set.mock.calls[0]?.[0] as { sortOrder: SQL }
    expect(new PgDialect().sqlToQuery(sortOrder).params).toEqual([SECOND_ID, 0, FIRST_ID, 1])
  })

  it('reorders the root categories when parentId is null', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()
    const { siblingsWhere } = mockReorderTransaction([ROOT_CATEGORY.id])

    const response = await apiRequest(PATH, {
      method: 'PUT',
      token,
      body: { parentId: null, categoryIds: [ROOT_CATEGORY.id] },
    })

    expect(response.status).toBe(204)
    expect(toQuery(siblingsWhere).sql).toBe('"categories"."parent_id" is null')
  })

  it('logs the admin action', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()
    mockReorderTransaction([FIRST_ID])

    await apiRequest(PATH, {
      method: 'PUT',
      token,
      body: { parentId: ROOT_CATEGORY.id, categoryIds: [FIRST_ID] },
    })

    expect(vi.mocked(logger.info)).toHaveBeenCalledWith({
      adminId: ADMIN_USER.id,
      action: 'admin_reorder_categories',
      parentId: ROOT_CATEGORY.id,
      categoryIds: [FIRST_ID],
    })
  })

  it.each([
    ['a sibling is missing from the body', [FIRST_ID, SECOND_ID], [FIRST_ID]],
    ['the body has a category of another parent', [FIRST_ID], [FIRST_ID, SECOND_ID]],
    ['the body swaps a sibling for another category', [FIRST_ID], [SECOND_ID]],
    ['the parent has no child or does not exist', [], [FIRST_ID]],
  ])('returns 409 CATEGORIES_ORDER_MISMATCH when %s', async (_label, siblingIds, categoryIds) => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()
    const { update } = mockReorderTransaction(siblingIds)

    const response = await apiRequest(PATH, {
      method: 'PUT',
      token,
      body: { parentId: ROOT_CATEGORY.id, categoryIds },
    })

    const body = (await response.json()) as { code: string }
    expect(response.status).toBe(409)
    expect(body.code).toBe('CATEGORIES_ORDER_MISMATCH')
    expect(update).not.toHaveBeenCalled()
    expect(vi.mocked(logger.info)).not.toHaveBeenCalledWith(
      expect.objectContaining({ action: 'admin_reorder_categories' }),
    )
  })

  it.each([
    ['duplicate ids', { parentId: null, categoryIds: [FIRST_ID, FIRST_ID] }],
    ['an empty array', { parentId: null, categoryIds: [] }],
    ['a non-uuid id', { parentId: null, categoryIds: ['not-a-uuid'] }],
    ['a non-uuid parentId', { parentId: 'not-a-uuid', categoryIds: [FIRST_ID] }],
    ['a missing parentId', { categoryIds: [FIRST_ID] }],
    ['an unknown key', { parentId: null, categoryIds: [FIRST_ID], sortOrder: 1 }],
  ])('returns 422 for %s', async (_label, body) => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()

    const response = await apiRequest(PATH, { method: 'PUT', token, body })

    expect(response.status).toBe(422)
    expect(vi.mocked(db.transaction)).not.toHaveBeenCalled()
  })

  it('returns 403 when user is not admin', async () => {
    const token = await generateTestToken(NON_ADMIN_USER.id)
    mockNonAdminAuth()

    const response = await apiRequest(PATH, {
      method: 'PUT',
      token,
      body: { parentId: null, categoryIds: [FIRST_ID] },
    })

    expect(response.status).toBe(403)
    expect(vi.mocked(db.transaction)).not.toHaveBeenCalled()
  })

  it('returns 401 when not authenticated', async () => {
    const response = await apiRequest(PATH, {
      method: 'PUT',
      body: { parentId: null, categoryIds: [FIRST_ID] },
    })

    expect(response.status).toBe(401)
  })

  it('returns 500 when the transaction fails', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()
    vi.mocked(db.transaction).mockRejectedValueOnce(new Error('db down'))

    const response = await apiRequest(PATH, {
      method: 'PUT',
      token,
      body: { parentId: null, categoryIds: [FIRST_ID] },
    })

    expect(response.status).toBe(500)
  })
})

describe('DELETE /v1/admin/categories/:id', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(db.query.accessTokens.findFirst).mockResolvedValue(ACCESS_TOKEN_ENTRY)
  })

  it('returns 204 and deletes the category (translations cascade via FK)', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()
    mockFindCategoryById(ROOT_CATEGORY)
    mockDeleteCategory(ROOT_CATEGORY)

    const response = await apiRequest(`/v1/admin/categories/${ROOT_CATEGORY.id}`, {
      method: 'DELETE',
      token,
    })

    expect(response.status).toBe(204)
  })

  it('returns 404 CATEGORY_NOT_FOUND when category does not exist', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()
    mockFindCategoryById(undefined)

    const response = await apiRequest(`/v1/admin/categories/${ROOT_CATEGORY.id}`, {
      method: 'DELETE',
      token,
    })

    const body = (await response.json()) as { code: string }
    expect(response.status).toBe(404)
    expect(body.code).toBe('CATEGORY_NOT_FOUND')
  })

  it('returns 422 when id is not a UUID', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()

    const response = await apiRequest('/v1/admin/categories/not-a-uuid', {
      method: 'DELETE',
      token,
    })

    expect(response.status).toBe(422)
  })

  it('returns 403 when user is not admin', async () => {
    const token = await generateTestToken(NON_ADMIN_USER.id)
    mockNonAdminAuth()

    const response = await apiRequest(`/v1/admin/categories/${ROOT_CATEGORY.id}`, {
      method: 'DELETE',
      token,
    })

    expect(response.status).toBe(403)
  })

  it('returns 401 when not authenticated', async () => {
    const response = await apiRequest(`/v1/admin/categories/${ROOT_CATEGORY.id}`, {
      method: 'DELETE',
    })
    expect(response.status).toBe(401)
  })

  it('logs at warn level on successful delete', async () => {
    const token = await generateTestToken(ADMIN_USER.id, { role: 'admin' })
    mockAdminAuth()
    mockFindCategoryById(ROOT_CATEGORY)
    mockDeleteCategory(ROOT_CATEGORY)

    await apiRequest(`/v1/admin/categories/${ROOT_CATEGORY.id}`, {
      method: 'DELETE',
      token,
    })

    expect(vi.mocked(logger.warn)).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'admin_delete_category', slug: 'electronics' }),
    )
  })
})
