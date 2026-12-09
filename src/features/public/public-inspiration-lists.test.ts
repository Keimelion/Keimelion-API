import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { env } from '../../config/env.js'
import { db } from '../../db/client.js'
import { apiRequest } from '../../shared/test/api-request.js'
import { makeAdminUser } from '../../shared/test/fixtures/users.js'
import { inspirationListsListResponseSchema } from '@keimelion/sdk/schemas'
import type { Image } from '../../db/entities/images/images.schema.js'
import type { InspirationListRow } from '../../shared/types/list.js'

const INSPIRATION_OWNER_ID = '00000000-0000-0000-0000-0000000000a1'
const LIST_ID = '00000000-0000-0000-0000-000000000010'
const OCCASION_TYPE_ID = '00000000-0000-0000-0000-000000000060'
const IMAGE_ID = '00000000-0000-0000-0000-000000000070'
const ENDPOINT = '/v1/public/inspiration-lists'
const MAX_INSPIRATION_LISTS = 24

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
      createdAt: new Date('2026-01-01'),
      updatedAt: new Date('2026-01-01'),
    },
    {
      occasionTypeId: OCCASION_TYPE_ID,
      locale: 'fr' as const,
      label: 'Anniversaire',
      createdAt: new Date('2026-01-01'),
      updatedAt: new Date('2026-01-01'),
    },
  ],
}

const INSPIRATION_LIST_ROW: InspirationListRow = {
  id: LIST_ID,
  occasionTypeId: OCCASION_TYPE_ID,
  title: 'Birthday ideas',
  slug: 'birthday-ideas-abc123',
  description: 'Gifts that always land',
  listStatus: 'active',
  visibility: 'public',
  eventDate: null,
  deletedAt: null,
  createdAt: new Date('2026-02-01'),
  updatedAt: new Date('2026-02-02'),
  occasionType: OCCASION_TYPE,
  listItems: [
    {
      id: '00000000-0000-0000-0000-000000000031',
      item: { id: '00000000-0000-0000-0000-000000000021', image: null },
    },
    {
      id: '00000000-0000-0000-0000-000000000032',
      item: { id: '00000000-0000-0000-0000-000000000022', image: COVER_IMAGE },
    },
    {
      id: '00000000-0000-0000-0000-000000000033',
      item: { id: '00000000-0000-0000-0000-000000000023', image: null },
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
  })

  it('asks for at most 24 lists', async () => {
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

    expect(body.lists[0]).toMatchObject({ occasionType: null, cover: null, itemCount: 0 })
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
})
