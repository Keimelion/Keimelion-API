import { describe, it, expect, vi, beforeEach } from 'vitest'
import { db } from '../../db/client.js'
import { apiRequest } from '../../shared/test/api-request.js'
import { categoriesListResponseSchema } from '@keimelion/sdk/schemas'

interface CategoryRow {
  id: string
  parentId: string | null
  name: string
  slug: string
  depth: number
  sortOrder: number | null
}

const ROOT_A: CategoryRow = {
  id: '00000000-0000-0000-0000-000000000001',
  parentId: null,
  name: 'Electronics',
  slug: 'electronics',
  depth: 0,
  sortOrder: null,
}

const ROOT_A_FR: CategoryRow = { ...ROOT_A, name: 'Électronique' }

const ROOT_B: CategoryRow = {
  id: '00000000-0000-0000-0000-000000000002',
  parentId: null,
  name: 'Fashion & Accessories',
  slug: 'fashion-accessories',
  depth: 0,
  sortOrder: null,
}

const CHILD_A1: CategoryRow = {
  id: '00000000-0000-0000-0000-000000000003',
  parentId: ROOT_A.id,
  name: 'Smartphones',
  slug: 'smartphones',
  depth: 1,
  sortOrder: null,
}

const GRANDCHILD_A1: CategoryRow = {
  id: '00000000-0000-0000-0000-000000000004',
  parentId: CHILD_A1.id,
  name: 'Android',
  slug: 'android',
  depth: 2,
  sortOrder: null,
}

interface CategoryTreeNodeShape {
  id: string
  slug: string
  name: string
  depth: number
  parentId: string | null
  children: CategoryTreeNodeShape[]
}

function mockFindAllCategoriesOrdered(rows: CategoryRow[]): void {
  const chain = {
    from: vi.fn().mockReturnThis(),
    leftJoin: vi.fn().mockReturnThis(),
    orderBy: vi.fn().mockResolvedValueOnce(rows),
  }
  vi.mocked(db.select).mockReturnValueOnce(chain as never)
}

describe('GET /v1/categories', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('returns 200 with an empty tree when there are no categories', async () => {
    mockFindAllCategoriesOrdered([])

    const response = await apiRequest('/v1/categories')

    const body = (await response.json()) as { categories: CategoryTreeNodeShape[] }
    expect(response.status).toBe(200)
    expect(body.categories).toHaveLength(0)
  })

  it('returns 200 with roots sorted alphabetically', async () => {
    mockFindAllCategoriesOrdered([ROOT_B, ROOT_A])

    const response = await apiRequest('/v1/categories')

    const body = (await response.json()) as { categories: CategoryTreeNodeShape[] }
    expect(response.status).toBe(200)
    expect(body.categories).toHaveLength(2)
    expect(body.categories[0]?.slug).toBe(ROOT_A.slug)
    expect(body.categories[1]?.slug).toBe(ROOT_B.slug)
  })

  it('nests children under their parent in the tree', async () => {
    mockFindAllCategoriesOrdered([ROOT_A, CHILD_A1, GRANDCHILD_A1])

    const response = await apiRequest('/v1/categories')

    const body = (await response.json()) as { categories: CategoryTreeNodeShape[] }
    categoriesListResponseSchema.parse(body)
    expect(response.status).toBe(200)
    expect(body.categories).toHaveLength(1)
    const root = body.categories[0]
    expect(root?.id).toBe(ROOT_A.id)
    expect(root?.children).toHaveLength(1)
    expect(root?.children[0]?.id).toBe(CHILD_A1.id)
    expect(root?.children[0]?.children).toHaveLength(1)
    expect(root?.children[0]?.children[0]?.id).toBe(GRANDCHILD_A1.id)
  })

  it.each([
    ['en', ['Books', 'Travel']],
    ['fr', ['Livres', 'Voyage']],
  ])('returns siblings in their saved order in %s', async (locale, [first = '', second = '']) => {
    mockFindAllCategoriesOrdered([
      { ...ROOT_A, name: first, sortOrder: 1 },
      { ...ROOT_B, name: second, sortOrder: 0 },
    ])

    const response = await apiRequest('/v1/categories', { headers: { 'Accept-Language': locale } })

    const body = categoriesListResponseSchema.parse(await response.json())
    expect(body.categories.map((category) => category.name)).toEqual([second, first])
  })

  it('returns siblings without a saved order after the ordered ones, by name', async () => {
    mockFindAllCategoriesOrdered([
      { ...ROOT_A, id: '00000000-0000-0000-0000-000000000005', name: 'Beauty' },
      { ...ROOT_A, id: '00000000-0000-0000-0000-000000000006', name: 'Art' },
      { ...ROOT_A, name: 'Zoo', sortOrder: 0 },
    ])

    const response = await apiRequest('/v1/categories')

    const body = categoriesListResponseSchema.parse(await response.json())
    expect(body.categories.map((category) => category.name)).toEqual(['Zoo', 'Art', 'Beauty'])
  })

  it('orders the children of a parent by their own saved order', async () => {
    const secondChild = { ...CHILD_A1, id: '00000000-0000-0000-0000-000000000007', name: 'Audio' }
    mockFindAllCategoriesOrdered([
      { ...ROOT_A, sortOrder: 1 },
      { ...ROOT_B, sortOrder: 0 },
      { ...secondChild, sortOrder: 1 },
      { ...CHILD_A1, sortOrder: 0 },
    ])

    const response = await apiRequest('/v1/categories')

    const body = categoriesListResponseSchema.parse(await response.json())
    expect(body.categories.map((category) => category.id)).toEqual([ROOT_B.id, ROOT_A.id])
    expect(body.categories[1]?.children.map((child) => child.name)).toEqual([
      'Smartphones',
      'Audio',
    ])
  })

  it('issues a single DB query to fetch the full tree', async () => {
    mockFindAllCategoriesOrdered([ROOT_A, CHILD_A1, GRANDCHILD_A1])

    await apiRequest('/v1/categories')

    expect(vi.mocked(db.select)).toHaveBeenCalledTimes(1)
  })

  it('does not require authentication', async () => {
    mockFindAllCategoriesOrdered([ROOT_A])

    const response = await apiRequest('/v1/categories')
    expect(response.status).toBe(200)
  })

  it('returns English names by default when no Accept-Language is provided', async () => {
    mockFindAllCategoriesOrdered([ROOT_A])

    const response = await apiRequest('/v1/categories')
    const body = (await response.json()) as { categories: CategoryTreeNodeShape[] }

    expect(response.status).toBe(200)
    expect(body.categories[0]?.name).toBe('Electronics')
  })

  it('returns French names when Accept-Language: fr is provided', async () => {
    mockFindAllCategoriesOrdered([ROOT_A_FR])

    const response = await apiRequest('/v1/categories', { headers: { 'Accept-Language': 'fr' } })
    const body = (await response.json()) as { categories: CategoryTreeNodeShape[] }

    expect(response.status).toBe(200)
    expect(body.categories[0]?.name).toBe('Électronique')
  })

  it('falls back to the default locale when the requested locale translation is missing', async () => {
    mockFindAllCategoriesOrdered([ROOT_A])

    const response = await apiRequest('/v1/categories', { headers: { 'Accept-Language': 'fr' } })
    const body = (await response.json()) as { categories: CategoryTreeNodeShape[] }

    expect(response.status).toBe(200)
    expect(body.categories[0]?.name).toBe('Electronics')
  })
})
