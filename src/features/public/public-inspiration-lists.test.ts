import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { env } from '../../config/env.js'
import { db } from '../../db/client.js'
import { apiRequest } from '../../shared/test/api-request.js'
import { makeAdminUser } from '../../shared/test/fixtures/users.js'
import {
  inspirationListsGetFeaturedResponseSchema,
  inspirationListsListResponseSchema,
  inspirationOccasionsListResponseSchema,
} from '@keimelion/sdk/schemas'
import type { Image } from '../../db/entities/images/images.schema.js'
import type { InspirationListRow } from '../../shared/types/list.js'

const INSPIRATION_OWNER_ID = '00000000-0000-0000-0000-0000000000a1'
const LIST_ID = '00000000-0000-0000-0000-000000000010'
const OCCASION_TYPE_ID = '00000000-0000-0000-0000-000000000060'
const IMAGE_ID = '00000000-0000-0000-0000-000000000070'
const ENDPOINT = '/v1/public/inspiration-lists'
const OCCASIONS_ENDPOINT = `${ENDPOINT}/occasions`
const FEATURED_ENDPOINT = `${ENDPOINT}/featured`
const FEATURED_SLUG = 'birthday-ideas-abc123'
const MAX_INSPIRATION_LISTS = 100

const INSPIRATION_OWNER = makeAdminUser({
  id: INSPIRATION_OWNER_ID,
  role: 'user',
  username: 'keimelion',
})

const COVER_IMAGE: Image = {
  id: IMAGE_ID,
  hash: 'cover-hash',
  fileKey: 'cover-key',
  mime: 'image/webp',
  sizeBytes: 2048,
  width: 800,
  height: 600,
  uploadedBy: INSPIRATION_OWNER_ID,
  createdAt: new Date('2026-01-01'),
  updatedAt: new Date('2026-01-01'),
}

const OCCASION_TYPE = {
  id: OCCASION_TYPE_ID,
  slug: 'birthday',
  emoji: null,
  sortOrder: 0,
  isActive: true,
  createdAt: new Date('2026-01-01'),
  updatedAt: new Date('2026-01-01'),
  translations: [
    {
      occasionTypeId: OCCASION_TYPE_ID,
      locale: 'en' as const,
      label: 'Birthday',
      intro: null,
      createdAt: new Date('2026-01-01'),
      updatedAt: new Date('2026-01-01'),
    },
    {
      occasionTypeId: OCCASION_TYPE_ID,
      locale: 'fr' as const,
      label: 'Anniversaire',
      intro: 'Des idées pour chaque âge.',
      createdAt: new Date('2026-01-01'),
      updatedAt: new Date('2026-01-01'),
    },
  ],
}

const TAG = {
  id: '00000000-0000-0000-0000-000000000080',
  name: 'Petit budget',
  slug: 'petit-budget',
  createdByUserId: null,
  createdAt: new Date('2026-01-01'),
  updatedAt: new Date('2026-01-01'),
}

const INSPIRATION_LIST_ROW: InspirationListRow = {
  id: LIST_ID,
  occasionTypeId: OCCASION_TYPE_ID,
  title: 'Birthday ideas',
  slug: 'birthday-ideas-abc123',
  description: 'Gifts that always land',
  visibility: 'public',
  eventDate: null,
  createdAt: new Date('2026-02-01'),
  updatedAt: new Date('2026-02-02'),
  occasionType: OCCASION_TYPE,
  listTags: [
    {
      listId: LIST_ID,
      tagId: TAG.id,
      createdAt: new Date('2026-02-01'),
      updatedAt: new Date('2026-02-01'),
      tag: TAG,
    },
  ],
  listItems: [
    {
      id: '00000000-0000-0000-0000-000000000031',
      updatedAt: new Date('2026-02-05'),
      item: {
        id: '00000000-0000-0000-0000-000000000021',
        image: null,
        sources: [{ price: '140.00', currency: 'EUR' }],
      },
    },
    {
      id: '00000000-0000-0000-0000-000000000032',
      updatedAt: new Date('2026-02-01'),
      item: {
        id: '00000000-0000-0000-0000-000000000022',
        image: COVER_IMAGE,
        sources: [{ price: '12.00', currency: 'EUR' }],
      },
    },
    {
      id: '00000000-0000-0000-0000-000000000033',
      updatedAt: new Date('2026-02-01'),
      item: { id: '00000000-0000-0000-0000-000000000023', image: null, sources: [] },
    },
  ],
}

function mockInspirationOwner(owner: typeof INSPIRATION_OWNER | undefined): void {
  vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(owner)
}

describe('GET /v1/public/inspiration-lists', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    env.INSPIRATION_OWNER_USER_ID = INSPIRATION_OWNER_ID
  })

  afterEach(() => {
    env.INSPIRATION_OWNER_USER_ID = null
  })

  it('returns the published lists of the inspiration account as summaries', async () => {
    mockInspirationOwner(INSPIRATION_OWNER)
    vi.mocked(db.query.lists.findMany).mockResolvedValueOnce([INSPIRATION_LIST_ROW] as never)

    const response = await apiRequest(ENDPOINT)
    const body = inspirationListsListResponseSchema.parse(await response.json())

    expect(response.status).toBe(200)
    expect(body.lists).toHaveLength(1)
    expect(body.lists[0]).toMatchObject({
      id: LIST_ID,
      slug: 'birthday-ideas-abc123',
      title: 'Birthday ideas',
      description: 'Gifts that always land',
      occasionType: { id: OCCASION_TYPE_ID, slug: 'birthday', label: 'Birthday', emoji: null },
      itemCount: 3,
    })
    expect(body.lists[0]?.cover?.id).toBe(IMAGE_ID)
    expect(body.lists[0]?.priceRange).toEqual({ min: '12.00', max: '140.00', currency: 'EUR' })
    expect(body.lists[0]?.tags).toEqual([{ id: TAG.id, name: TAG.name, slug: TAG.slug }])
  })

  it('asks for at most 100 lists', async () => {
    mockInspirationOwner(INSPIRATION_OWNER)

    await apiRequest(ENDPOINT)

    expect(vi.mocked(db.query.lists.findMany)).toHaveBeenCalledWith(
      expect.objectContaining({ limit: MAX_INSPIRATION_LISTS }),
    )
  })

  it('labels the occasion in the request language', async () => {
    mockInspirationOwner(INSPIRATION_OWNER)
    vi.mocked(db.query.lists.findMany).mockResolvedValueOnce([INSPIRATION_LIST_ROW] as never)

    const response = await apiRequest(ENDPOINT, { headers: { 'Accept-Language': 'fr-FR' } })
    const body = inspirationListsListResponseSchema.parse(await response.json())

    expect(body.lists[0]?.occasionType?.label).toBe('Anniversaire')
  })

  it('returns a null occasion and cover when the list has neither', async () => {
    mockInspirationOwner(INSPIRATION_OWNER)
    vi.mocked(db.query.lists.findMany).mockResolvedValueOnce([
      { ...INSPIRATION_LIST_ROW, occasionTypeId: null, occasionType: null, listItems: [] },
    ] as never)

    const response = await apiRequest(ENDPOINT)
    const body = inspirationListsListResponseSchema.parse(await response.json())

    expect(body.lists[0]).toMatchObject({
      occasionType: null,
      cover: null,
      priceRange: null,
      itemCount: 0,
    })
  })

  it('returns an empty array without querying when INSPIRATION_OWNER_USER_ID is unset', async () => {
    env.INSPIRATION_OWNER_USER_ID = null

    const response = await apiRequest(ENDPOINT)

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ lists: [] })
    expect(vi.mocked(db.query.users.findFirst)).not.toHaveBeenCalled()
    expect(vi.mocked(db.query.lists.findMany)).not.toHaveBeenCalled()
  })

  it.each([
    { case: 'missing', owner: undefined },
    { case: 'banned', owner: { ...INSPIRATION_OWNER, bannedAt: new Date('2026-03-01') } },
    { case: 'deleted', owner: { ...INSPIRATION_OWNER, deletedAt: new Date('2026-03-01') } },
  ])('returns an empty array when the inspiration account is $case', async ({ owner }) => {
    mockInspirationOwner(owner)

    const response = await apiRequest(ENDPOINT)

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ lists: [] })
    expect(vi.mocked(db.query.lists.findMany)).not.toHaveBeenCalled()
  })

  it('never exposes the list visibility, its owner or its items', async () => {
    mockInspirationOwner(INSPIRATION_OWNER)
    vi.mocked(db.query.lists.findMany).mockResolvedValueOnce([INSPIRATION_LIST_ROW] as never)

    const response = await apiRequest(ENDPOINT)
    const body = (await response.json()) as { lists: Record<string, unknown>[] }

    expect(body.lists[0]).not.toHaveProperty('visibility')
    expect(body.lists[0]).not.toHaveProperty('owner')
    expect(body.lists[0]).not.toHaveProperty('listItems')
    expect(body.lists[0]?.cover).not.toHaveProperty('uploadedBy')
  })

  it('is reachable without an Authorization header', async () => {
    mockInspirationOwner(INSPIRATION_OWNER)

    const response = await apiRequest(ENDPOINT)

    expect(response.status).toBe(200)
    expect(vi.mocked(db.query.accessTokens.findFirst)).not.toHaveBeenCalled()
  })

  it('dates a list from its latest change, items included', async () => {
    mockInspirationOwner(INSPIRATION_OWNER)
    vi.mocked(db.query.lists.findMany).mockResolvedValueOnce([INSPIRATION_LIST_ROW] as never)

    const response = await apiRequest(ENDPOINT)
    const body = inspirationListsListResponseSchema.parse(await response.json())

    expect(body.lists[0]?.updatedAt).toEqual(new Date('2026-02-05'))
  })

  it('refuses a malformed occasion slug', async () => {
    const response = await apiRequest(`${ENDPOINT}?occasion=Not%20a%20slug`)

    expect(response.status).toBe(422)
    expect(vi.mocked(db.query.lists.findMany)).not.toHaveBeenCalled()
  })
})

describe('GET /v1/public/inspiration-lists/occasions', () => {
  const EMPTY_OCCASION_TYPE = {
    ...OCCASION_TYPE,
    id: '00000000-0000-0000-0000-000000000061',
    slug: 'other',
    translations: [],
  }

  function mockPublishedCounts(rows: unknown[]): void {
    const chain = { from: vi.fn(), where: vi.fn(), groupBy: vi.fn().mockResolvedValue(rows) }
    chain.from.mockReturnValue(chain)
    chain.where.mockReturnValue(chain)
    vi.mocked(db.select).mockReturnValue(chain as never)
  }

  beforeEach(() => {
    vi.clearAllMocks()
    env.INSPIRATION_OWNER_USER_ID = INSPIRATION_OWNER_ID
    vi.mocked(db.query.occasionTypes.findMany).mockResolvedValueOnce([
      OCCASION_TYPE,
      EMPTY_OCCASION_TYPE,
    ])
  })

  afterEach(() => {
    env.INSPIRATION_OWNER_USER_ID = null
  })

  it('returns every occasion with its number of lists, empty ones included', async () => {
    mockInspirationOwner(INSPIRATION_OWNER)
    mockPublishedCounts([
      { occasionTypeId: OCCASION_TYPE_ID, listCount: 7, updatedAt: new Date('2026-02-05') },
      { occasionTypeId: null, listCount: 2, updatedAt: new Date('2026-02-09') },
    ])

    const response = await apiRequest(OCCASIONS_ENDPOINT, { headers: { 'Accept-Language': 'fr' } })
    const body = inspirationOccasionsListResponseSchema.parse(await response.json())

    expect(response.status).toBe(200)
    expect(body.occasions).toEqual([
      {
        id: OCCASION_TYPE_ID,
        slug: 'birthday',
        label: 'Anniversaire',
        emoji: null,
        intro: 'Des idées pour chaque âge.',
        listCount: 7,
        updatedAt: new Date('2026-02-05'),
      },
      expect.objectContaining({ slug: 'other', intro: null, listCount: 0, updatedAt: null }),
    ])
  })

  it('leaves the intro out when it is not written in the request language', async () => {
    mockInspirationOwner(INSPIRATION_OWNER)
    mockPublishedCounts([])

    const response = await apiRequest(OCCASIONS_ENDPOINT, { headers: { 'Accept-Language': 'en' } })
    const body = inspirationOccasionsListResponseSchema.parse(await response.json())

    expect(body.occasions[0]).toMatchObject({ label: 'Birthday', intro: null })
  })

  it('counts no list when the inspiration account is banned', async () => {
    mockInspirationOwner({ ...INSPIRATION_OWNER, bannedAt: new Date('2026-03-01') })

    const response = await apiRequest(OCCASIONS_ENDPOINT)
    const body = inspirationOccasionsListResponseSchema.parse(await response.json())

    expect(body.occasions.map((occasion) => occasion.listCount)).toEqual([0, 0])
    expect(vi.mocked(db.select)).not.toHaveBeenCalled()
  })
})

describe('GET /v1/public/inspiration-lists/featured', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    env.INSPIRATION_OWNER_USER_ID = INSPIRATION_OWNER_ID
    env.INSPIRATION_FEATURED_SLUG = FEATURED_SLUG
  })

  afterEach(() => {
    env.INSPIRATION_OWNER_USER_ID = null
    env.INSPIRATION_FEATURED_SLUG = null
  })

  async function requestFeaturedList() {
    const response = await apiRequest(FEATURED_ENDPOINT)
    expect(response.status).toBe(200)
    return inspirationListsGetFeaturedResponseSchema.parse(await response.json()).list
  }

  it('returns the summary of the configured list', async () => {
    mockInspirationOwner(INSPIRATION_OWNER)
    vi.mocked(db.query.lists.findFirst).mockResolvedValueOnce(INSPIRATION_LIST_ROW)

    expect(await requestFeaturedList()).toMatchObject({ slug: FEATURED_SLUG, itemCount: 3 })
  })

  it('returns null when the slug is unknown or its list private', async () => {
    mockInspirationOwner(INSPIRATION_OWNER)
    vi.mocked(db.query.lists.findFirst).mockResolvedValueOnce(undefined)

    expect(await requestFeaturedList()).toBeNull()
  })

  it('returns null without querying when no slug is configured', async () => {
    env.INSPIRATION_FEATURED_SLUG = null

    expect(await requestFeaturedList()).toBeNull()
    expect(vi.mocked(db.query.lists.findFirst)).not.toHaveBeenCalled()
  })

  it('returns null when the inspiration account is banned', async () => {
    mockInspirationOwner({ ...INSPIRATION_OWNER, bannedAt: new Date('2026-03-01') })

    expect(await requestFeaturedList()).toBeNull()
    expect(vi.mocked(db.query.lists.findFirst)).not.toHaveBeenCalled()
  })
})
