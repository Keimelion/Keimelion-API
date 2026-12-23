import { beforeEach, describe, expect, it, vi } from 'vitest'
import { db } from '../../db/client.js'
import { apiRequest } from '../../shared/test/api-request.js'
import { makeAdminUser } from '../../shared/test/fixtures/users.js'
import { inspirationListsListResponseSchema } from '@keimelion/sdk/schemas'
import type { Image } from '../../db/entities/images/images.schema.js'
import type { InspirationListRow, InspirationOwnerRow } from '../../shared/types/list.js'
import type { User } from '../../db/entities/users/users.schema.js'

const KEIMELION_ID = '00000000-0000-0000-0000-0000000000a1'
const LIST_ID = '00000000-0000-0000-0000-000000000010'
const OCCASION_TYPE_ID = '00000000-0000-0000-0000-000000000060'
const IMAGE_ID = '00000000-0000-0000-0000-000000000070'
const CREATOR_ID = '00000000-0000-0000-0000-0000000000c1'
const CREATOR_LIST_ID = '00000000-0000-0000-0000-000000000011'
const ENDPOINT = '/v1/public/inspiration-lists'

const KEIMELION_ACCOUNT = makeAdminUser({
  id: KEIMELION_ID,
  role: 'creator',
  username: 'keimelion',
})

const CREATOR = makeAdminUser({ id: CREATOR_ID, role: 'creator', username: 'jane' })

const COVER_IMAGE: Image = {
  id: IMAGE_ID,
  hash: 'cover-hash',
  fileKey: 'cover-key',
  mime: 'image/webp',
  sizeBytes: 2048,
  width: 800,
  height: 600,
  uploadedBy: KEIMELION_ID,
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
  visibility: 'public',
  isInspiration: true,
  coverImageId: null,
  coverImage: null,
  personalNote: null,
  language: 'fr',
  eventDate: null,
  createdAt: new Date('2026-02-01'),
  updatedAt: new Date('2026-02-02'),
  occasionType: OCCASION_TYPE,
  listUsers: [{ userId: KEIMELION_ID, role: 'owner', user: toOwnerRow(KEIMELION_ACCOUNT) }],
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

const CREATOR_LIST_ROW: InspirationListRow = {
  ...INSPIRATION_LIST_ROW,
  id: CREATOR_LIST_ID,
  slug: 'my-picks-def456',
  title: 'My picks',
  isInspiration: true,
  personalNote: 'Gifts I would buy for myself',
  language: 'en',
  createdAt: new Date('2026-03-01'),
  listUsers: [
    {
      userId: CREATOR_ID,
      role: 'owner',
      user: { ...toOwnerRow(CREATOR), avatarImage: COVER_IMAGE },
    },
  ],
}

function toOwnerRow(user: User): InspirationOwnerRow {
  return {
    id: user.id,
    username: user.username,
    deletedAt: user.deletedAt,
    bannedAt: user.bannedAt,
    avatarImage: null,
  }
}

function mockInspirationLists(rows: InspirationListRow[]): void {
  vi.mocked(db.query.lists.findMany).mockResolvedValueOnce(rows)
}

describe('GET /v1/public/inspiration-lists', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('returns the published lists as summaries, the Keimelion account as a creator like the others', async () => {
    mockInspirationLists([CREATOR_LIST_ROW, INSPIRATION_LIST_ROW])

    const response = await apiRequest(ENDPOINT)
    const body = inspirationListsListResponseSchema.parse(await response.json())

    expect(response.status).toBe(200)
    expect(body.lists.map((list) => list.id)).toEqual([CREATOR_LIST_ID, LIST_ID])
    expect(body.lists[1]).toMatchObject({
      id: LIST_ID,
      slug: 'birthday-ideas-abc123',
      title: 'Birthday ideas',
      description: 'Gifts that always land',
      personalNote: null,
      language: 'fr',
      creator: { id: KEIMELION_ID, username: 'keimelion', avatar: null },
      occasionType: { id: OCCASION_TYPE_ID, slug: 'birthday', label: 'Birthday', emoji: null },
      itemCount: 3,
    })
    expect(body.lists[1]?.cover?.id).toBe(IMAGE_ID)
  })

  it('shows the cover of the list before the photo of its first gift', async () => {
    const ownCover = { ...COVER_IMAGE, id: '00000000-0000-0000-0000-000000000071' }
    mockInspirationLists([
      { ...INSPIRATION_LIST_ROW, coverImageId: ownCover.id, coverImage: ownCover },
    ])

    const response = await apiRequest(ENDPOINT)
    const body = inspirationListsListResponseSchema.parse(await response.json())

    expect(body.lists[0]?.cover?.id).toBe(ownCover.id)
  })

  it('has no cover when neither the list nor its gifts have an image', async () => {
    mockInspirationLists([{ ...INSPIRATION_LIST_ROW, listItems: [] }])

    const response = await apiRequest(ENDPOINT)
    const body = inspirationListsListResponseSchema.parse(await response.json())

    expect(body.lists[0]?.cover).toBeNull()
  })

  it('exposes the creator and the personal note of a creator list', async () => {
    mockInspirationLists([CREATOR_LIST_ROW])

    const response = await apiRequest(ENDPOINT)
    const body = inspirationListsListResponseSchema.parse(await response.json())

    expect(body.lists[0]).toMatchObject({
      personalNote: 'Gifts I would buy for myself',
      creator: { id: CREATOR_ID, username: 'jane', avatar: { id: IMAGE_ID } },
    })
  })

  it('gives every summary its stored language, never null', async () => {
    mockInspirationLists([CREATOR_LIST_ROW, INSPIRATION_LIST_ROW])

    const response = await apiRequest(ENDPOINT)
    const body = inspirationListsListResponseSchema.parse(await response.json())

    expect(body.lists.map((list) => list.language)).toEqual(['en', 'fr'])
  })

  it('returns every inspiration list, newest first, without a cap', async () => {
    await apiRequest(ENDPOINT)

    const query = vi.mocked(db.query.lists.findMany).mock.calls[0]?.[0]
    expect(query).not.toHaveProperty('limit')
    expect(query).toHaveProperty('orderBy')
  })

  it('loads the owner in one query, without any credential or contact column', async () => {
    await apiRequest(ENDPOINT)

    const query = vi.mocked(db.query.lists.findMany).mock.calls[0]?.[0]
    expect(vi.mocked(db.query.lists.findMany)).toHaveBeenCalledTimes(1)
    expect(query?.with?.listUsers).toMatchObject({
      columns: { userId: true, role: true },
      with: {
        user: {
          columns: { id: true, username: true, deletedAt: true, bannedAt: true },
        },
      },
    })
  })

  it('labels the occasion in the request language', async () => {
    mockInspirationLists([INSPIRATION_LIST_ROW])

    const response = await apiRequest(ENDPOINT, { headers: { 'Accept-Language': 'fr-FR' } })
    const body = inspirationListsListResponseSchema.parse(await response.json())

    expect(body.lists[0]?.occasionType?.label).toBe('Anniversaire')
  })

  it('returns a null occasion and cover when the list has neither', async () => {
    mockInspirationLists([
      { ...INSPIRATION_LIST_ROW, occasionTypeId: null, occasionType: null, listItems: [] },
    ])

    const response = await apiRequest(ENDPOINT)
    const body = inspirationListsListResponseSchema.parse(await response.json())

    expect(body.lists[0]).toMatchObject({ occasionType: null, cover: null, itemCount: 0 })
  })

  it('returns an empty array when there is no inspiration list', async () => {
    const response = await apiRequest(ENDPOINT)

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ lists: [] })
  })

  it('never exposes the list visibility, its owner, its flag or its items', async () => {
    mockInspirationLists([CREATOR_LIST_ROW])

    const response = await apiRequest(ENDPOINT)
    const body = (await response.json()) as { lists: Record<string, unknown>[] }

    expect(body.lists[0]).not.toHaveProperty('visibility')
    expect(body.lists[0]).not.toHaveProperty('owner')
    expect(body.lists[0]).not.toHaveProperty('isInspiration')
    expect(body.lists[0]).not.toHaveProperty('listUsers')
    expect(body.lists[0]).not.toHaveProperty('listItems')
    expect(body.lists[0]?.creator).not.toHaveProperty('role')
    expect(body.lists[0]?.creator).not.toHaveProperty('bannedAt')
    expect(body.lists[0]?.cover).not.toHaveProperty('uploadedBy')
  })

  it('is reachable without an Authorization header', async () => {
    const response = await apiRequest(ENDPOINT)

    expect(response.status).toBe(200)
    expect(vi.mocked(db.query.accessTokens.findFirst)).not.toHaveBeenCalled()
  })
})
