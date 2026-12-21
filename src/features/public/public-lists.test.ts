import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { env } from '../../config/env.js'
import { db } from '../../db/client.js'
import { apiRequest } from '../../shared/test/api-request.js'
import { ItemStatuses } from '@keimelion/sdk/enums'
import { publicListsGetResponseSchema } from '@keimelion/sdk/schemas'

const OWNER_USER = {
  id: '00000000-0000-0000-0000-000000000001',
  email: 'owner@example.com',
  username: 'owner',
  passwordHash: 'hashed',
  authProvider: 'email' as const,
  role: 'user' as const,
  avatarImageId: null,
  cgvAcceptedAt: new Date('2024-01-01'),
  isMarketingOptedIn: false,
  defaultCurrencyCode: 'USD',
  emailVerifyTokenHash: null,
  emailVerifyTokenExpiresAt: null,
  emailVerifiedAt: new Date('2024-01-02'),
  passwordResetTokenHash: null,
  passwordResetTokenExpiresAt: null,
  lastActiveAt: null,
  deletedAt: null,
  bannedAt: null,
  banReason: null,
  createdAt: new Date('2024-01-01'),
  updatedAt: new Date('2024-01-01'),
  avatarImage: null,
}

const LIST_ID = '00000000-0000-0000-0000-000000000010'
const ITEM_ID = '00000000-0000-0000-0000-000000000020'
const LIST_ITEM_ID = '00000000-0000-0000-0000-000000000030'
const OTHER_LIST_ITEM_ID = '00000000-0000-0000-0000-000000000031'
const LIST_SLUG = 'my-shared-wishlist'

const PUBLIC_LIST_ROW = {
  id: LIST_ID,
  occasionTypeId: null,
  eventDate: null,
  title: 'My Shared Wishlist',
  slug: LIST_SLUG,
  description: 'A list to share',
  visibility: 'public' as const,
  isInspiration: false,
  personalNote: null,
  createdAt: new Date('2024-01-01'),
  updatedAt: new Date('2024-01-01'),
  listUsers: [
    {
      id: '00000000-0000-0000-0000-000000000040',
      listId: LIST_ID,
      userId: OWNER_USER.id,
      invitedEmail: null,
      role: 'owner' as const,
      inviteStatus: 'accepted',
      inviteToken: null,
      inviteTokenExpiresAt: null,
      acceptedAt: new Date('2024-01-01'),
      createdAt: new Date('2024-01-01'),
      updatedAt: new Date('2024-01-01'),
      user: OWNER_USER,
    },
  ],
  listTags: [],
  listItems: [
    {
      id: LIST_ITEM_ID,
      listId: LIST_ID,
      itemId: ITEM_ID,
      quantityDesired: 1,
      quantityReservedTotal: 0,
      sortOrder: null,
      creatorNote: null,
      customName: null,
      customUrl: null,
      createdAt: new Date('2024-01-01'),
      updatedAt: new Date('2024-01-01'),
      item: {
        id: ITEM_ID,
        name: 'A nice item',
        description: null,
        imageId: null,
        image: null,
        createdByUserId: OWNER_USER.id,
        createdAt: new Date('2024-01-01'),
        updatedAt: new Date('2024-01-01'),
        sources: [],
        itemCategories: [],
        itemTags: [],
      },
    },
  ],
}

function buildCreatorListRow(
  fields: { isInspiration: boolean; personalNote: string | null },
  role: 'creator' | 'user' = 'creator',
): typeof PUBLIC_LIST_ROW {
  const [ownerMembership] = PUBLIC_LIST_ROW.listUsers
  if (!ownerMembership) throw new Error('PUBLIC_LIST_ROW has no owner')
  return {
    ...PUBLIC_LIST_ROW,
    ...fields,
    listUsers: [{ ...ownerMembership, user: { ...OWNER_USER, role } }],
  } as typeof PUBLIC_LIST_ROW
}

interface PublicListResponse {
  list: {
    id: string
    title: string
    slug: string
    description: string | null
    occasionTypeId: string | null
    owner: { id: string; username: string | null } | null
    tags: unknown[]
    items: { id: string; itemStatus: string; item: { id: string; name: string } }[]
  }
}

describe('GET /v1/public/lists/:slug', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('keeps item availability for guests but never exposes the list visibility or who added an item', async () => {
    const adder = { ...OWNER_USER, id: '00000000-0000-0000-0000-000000000002' }
    const [listItem] = PUBLIC_LIST_ROW.listItems
    vi.mocked(db.query.lists.findFirst).mockResolvedValueOnce({
      ...PUBLIC_LIST_ROW,
      listItems: [{ ...listItem, addedByUserId: adder.id, addedByUser: adder }],
    } as never)

    const response = await apiRequest(`/v1/public/lists/${LIST_SLUG}`)

    const body = (await response.json()) as {
      list: Record<string, unknown> & { items: Record<string, unknown>[] }
    }
    expect(response.status).toBe(200)
    expect(body.list).not.toHaveProperty('visibility')
    expect(body.list.items[0]).not.toHaveProperty('addedBy')
    expect(body.list.items[0]).not.toHaveProperty('addedByUserId')
    expect(body.list.items[0]).toMatchObject({
      quantityDesired: 1,
      quantityReservedTotal: 0,
      itemStatus: 'available',
    })
  })

  it('returns 200 with the public list payload when the slug exists', async () => {
    vi.mocked(db.query.lists.findFirst).mockResolvedValueOnce(PUBLIC_LIST_ROW)

    const response = await apiRequest(`/v1/public/lists/${LIST_SLUG}`)
    const body = (await response.json()) as PublicListResponse
    publicListsGetResponseSchema.parse(body)

    expect(response.status).toBe(200)
    expect(body.list.id).toBe(LIST_ID)
    expect(body.list.slug).toBe(LIST_SLUG)
    expect(body.list.owner?.id).toBe(OWNER_USER.id)
    expect(body.list.owner?.username).toBe('owner')
    expect(body.list.items).toHaveLength(1)
    expect(body.list.items[0]?.itemStatus).toBe('available')
    expect(body.list.items[0]?.item.name).toBe('A nice item')
  })

  it('exposes the list eventDate, null when unset', async () => {
    vi.mocked(db.query.lists.findFirst).mockResolvedValueOnce({
      ...PUBLIC_LIST_ROW,
      eventDate: '2026-12-25',
    })

    const response = await apiRequest(`/v1/public/lists/${LIST_SLUG}`)

    expect(response.status).toBe(200)
    expect(publicListsGetResponseSchema.parse(await response.json()).list.eventDate).toBe(
      '2026-12-25',
    )

    vi.mocked(db.query.lists.findFirst).mockResolvedValueOnce(PUBLIC_LIST_ROW)
    const unsetResponse = await apiRequest(`/v1/public/lists/${LIST_SLUG}`)
    expect(publicListsGetResponseSchema.parse(await unsetResponse.json()).list.eventDate).toBeNull()
  })

  it('resolves the list item name to the catalogue item name when no customName is set', async () => {
    vi.mocked(db.query.lists.findFirst).mockResolvedValueOnce(PUBLIC_LIST_ROW)

    const response = await apiRequest(`/v1/public/lists/${LIST_SLUG}`)
    const body = publicListsGetResponseSchema.parse(await response.json())

    expect(response.status).toBe(200)
    expect(body.list.items[0]?.customName).toBeNull()
    expect(body.list.items[0]?.name).toBe('A nice item')
  })

  it('resolves the list item name to the customName when set, keeping the catalogue name on item', async () => {
    const customName = 'The blue one, please'
    const customNamedRow = {
      ...PUBLIC_LIST_ROW,
      listItems: [{ ...PUBLIC_LIST_ROW.listItems[0], customName }],
    }
    vi.mocked(db.query.lists.findFirst).mockResolvedValueOnce(customNamedRow)

    const response = await apiRequest(`/v1/public/lists/${LIST_SLUG}`)
    const body = publicListsGetResponseSchema.parse(await response.json())

    expect(response.status).toBe(200)
    expect(body.list.items[0]?.customName).toBe(customName)
    expect(body.list.items[0]?.name).toBe(customName)
    expect(body.list.items[0]?.item.name).toBe('A nice item')
  })

  it('exposes the personal customUrl of each list item, null when unset', async () => {
    const customUrl = 'https://tiny-shop.example/product/42?ref=newsletter'
    const customUrlRow = {
      ...PUBLIC_LIST_ROW,
      listItems: [
        { ...PUBLIC_LIST_ROW.listItems[0], customUrl },
        { ...PUBLIC_LIST_ROW.listItems[0], id: OTHER_LIST_ITEM_ID },
      ],
    }
    vi.mocked(db.query.lists.findFirst).mockResolvedValueOnce(customUrlRow)

    const response = await apiRequest(`/v1/public/lists/${LIST_SLUG}`)
    const body = publicListsGetResponseSchema.parse(await response.json())

    expect(response.status).toBe(200)
    expect(body.list.items.map((listItem) => listItem.customUrl)).toEqual([customUrl, null])
    expect(body.list.items[0]?.item.sources).toEqual([])
  })

  it('computes itemStatus from the reserved total: reserved once every desired unit is booked', async () => {
    const [listItem] = PUBLIC_LIST_ROW.listItems
    const reservedRow = {
      ...PUBLIC_LIST_ROW,
      listItems: [
        { ...listItem, id: LIST_ITEM_ID, quantityDesired: 2, quantityReservedTotal: 2 },
        { ...listItem, id: OTHER_LIST_ITEM_ID, quantityDesired: 2, quantityReservedTotal: 1 },
      ],
    }
    vi.mocked(db.query.lists.findFirst).mockResolvedValueOnce(reservedRow)

    const response = await apiRequest(`/v1/public/lists/${LIST_SLUG}`)
    const body = publicListsGetResponseSchema.parse(await response.json())

    expect(response.status).toBe(200)
    expect(body.list.items.map((item) => [item.quantityReservedTotal, item.itemStatus])).toEqual([
      [2, ItemStatuses.RESERVED],
      [1, ItemStatuses.AVAILABLE],
    ])
  })

  describe('inspiration flag', () => {
    afterEach(() => {
      env.INSPIRATION_OWNER_USER_ID = null
    })

    it('marks a list owned by the inspiration account as an inspiration list', async () => {
      env.INSPIRATION_OWNER_USER_ID = OWNER_USER.id
      vi.mocked(db.query.lists.findFirst).mockResolvedValueOnce(PUBLIC_LIST_ROW)

      const response = await apiRequest(`/v1/public/lists/${LIST_SLUG}`)

      expect(response.status).toBe(200)
      expect(publicListsGetResponseSchema.parse(await response.json()).list).toMatchObject({
        isInspiration: true,
        creator: null,
      })
    })

    it('ignores the column on a list of the inspiration account', async () => {
      env.INSPIRATION_OWNER_USER_ID = OWNER_USER.id
      vi.mocked(db.query.lists.findFirst).mockResolvedValueOnce({
        ...PUBLIC_LIST_ROW,
        isInspiration: false,
      })

      const response = await apiRequest(`/v1/public/lists/${LIST_SLUG}`)

      expect(publicListsGetResponseSchema.parse(await response.json()).list.isInspiration).toBe(
        true,
      )
    })

    it('marks a published creator list as an inspiration list and exposes its creator and note', async () => {
      vi.mocked(db.query.lists.findFirst).mockResolvedValueOnce(
        buildCreatorListRow({ isInspiration: true, personalNote: 'My favourite gifts' }),
      )

      const response = await apiRequest(`/v1/public/lists/${LIST_SLUG}`)

      expect(response.status).toBe(200)
      const { list } = publicListsGetResponseSchema.parse(await response.json())
      expect(list).toMatchObject({
        isInspiration: true,
        personalNote: 'My favourite gifts',
        creator: { id: OWNER_USER.id, username: 'owner', avatar: null },
        owner: { id: OWNER_USER.id, username: 'owner' },
      })
    })

    it.each([
      { case: 'not published', isInspiration: false, role: 'creator' as const },
      {
        case: 'owned by an account that is no longer a creator',
        isInspiration: true,
        role: 'user' as const,
      },
    ])('leaves a creator list out of inspiration when $case', async ({ isInspiration, role }) => {
      vi.mocked(db.query.lists.findFirst).mockResolvedValueOnce(
        buildCreatorListRow({ isInspiration, personalNote: null }, role),
      )

      const response = await apiRequest(`/v1/public/lists/${LIST_SLUG}`)

      expect(publicListsGetResponseSchema.parse(await response.json()).list).toMatchObject({
        isInspiration: false,
        creator: null,
        personalNote: null,
      })
    })

    it.each([
      { case: 'unset', inspirationOwnerUserId: null },
      { case: 'another account', inspirationOwnerUserId: '00000000-0000-0000-0000-0000000000a1' },
    ])(
      'leaves the flag false when the inspiration account is $case',
      async ({ inspirationOwnerUserId }) => {
        env.INSPIRATION_OWNER_USER_ID = inspirationOwnerUserId
        vi.mocked(db.query.lists.findFirst).mockResolvedValueOnce(PUBLIC_LIST_ROW)

        const response = await apiRequest(`/v1/public/lists/${LIST_SLUG}`)

        expect(publicListsGetResponseSchema.parse(await response.json()).list.isInspiration).toBe(
          false,
        )
      },
    )
  })

  it('returns 404 when the slug does not match any list', async () => {
    vi.mocked(db.query.lists.findFirst).mockResolvedValueOnce(undefined)

    const response = await apiRequest(`/v1/public/lists/${LIST_SLUG}`)

    expect(response.status).toBe(404)
  })

  it('returns 404 for a private list, the exact response of an unknown slug', async () => {
    vi.mocked(db.query.lists.findFirst).mockResolvedValueOnce({
      ...PUBLIC_LIST_ROW,
      visibility: 'private' as const,
    })
    const privateResponse = await apiRequest(`/v1/public/lists/${LIST_SLUG}`)

    vi.mocked(db.query.lists.findFirst).mockResolvedValueOnce(undefined)
    const unknownResponse = await apiRequest(`/v1/public/lists/${LIST_SLUG}`)

    expect(privateResponse.status).toBe(404)
    expect(await privateResponse.json()).toEqual(await unknownResponse.json())
  })

  it.each([
    ['banned', { bannedAt: new Date('2026-12-01') }],
    ['deleted', { deletedAt: new Date('2026-12-01') }],
  ])(
    'returns 404 when the owner account is %s, the exact response of an unknown slug',
    async (_state, ownerState) => {
      const [ownerMembership] = PUBLIC_LIST_ROW.listUsers
      vi.mocked(db.query.lists.findFirst).mockResolvedValueOnce({
        ...PUBLIC_LIST_ROW,
        listUsers: [{ ...ownerMembership, user: { ...OWNER_USER, ...ownerState } }],
      } as never)
      const hiddenResponse = await apiRequest(`/v1/public/lists/${LIST_SLUG}`)

      vi.mocked(db.query.lists.findFirst).mockResolvedValueOnce(undefined)
      const unknownResponse = await apiRequest(`/v1/public/lists/${LIST_SLUG}`)

      expect(hiddenResponse.status).toBe(404)
      expect(await hiddenResponse.json()).toEqual(await unknownResponse.json())
    },
  )

  it('returns 200 again once the owner is unbanned (nothing was deleted)', async () => {
    vi.mocked(db.query.lists.findFirst).mockResolvedValueOnce(PUBLIC_LIST_ROW)

    const response = await apiRequest(`/v1/public/lists/${LIST_SLUG}`)

    expect(response.status).toBe(200)
  })

  it('returns 404 when the list does not exist (deleted)', async () => {
    vi.mocked(db.query.lists.findFirst).mockResolvedValueOnce(undefined)

    const response = await apiRequest('/v1/public/lists/deleted-list')

    expect(response.status).toBe(404)
  })

  it('returns 422 when the slug fails the slug regex validation', async () => {
    const response = await apiRequest('/v1/public/lists/Not%20A%20Slug')

    expect(response.status).toBe(422)
  })

  it('does not expose owner email, password hash, or any raw user fields', async () => {
    vi.mocked(db.query.lists.findFirst).mockResolvedValueOnce(PUBLIC_LIST_ROW)

    const response = await apiRequest(`/v1/public/lists/${LIST_SLUG}`)
    const raw = await response.text()

    expect(response.status).toBe(200)
    expect(raw).not.toContain('owner@example.com')
    expect(raw).not.toContain('passwordHash')
    expect(raw).not.toContain('password_hash')
    expect(raw).not.toContain('hashed')
    expect(raw).not.toContain('isCgvAccepted')
    expect(raw).not.toContain('emailVerifiedAt')
    expect(raw).not.toContain('reservations')
    expect(raw).not.toContain('reservedBy')
    expect(raw).not.toContain('reserverId')
  })

  it('does not expose reservation records on list items', async () => {
    vi.mocked(db.query.lists.findFirst).mockResolvedValueOnce(PUBLIC_LIST_ROW)

    const response = await apiRequest(`/v1/public/lists/${LIST_SLUG}`)
    const body = (await response.json()) as { list: { items: Record<string, unknown>[] } }

    expect(response.status).toBe(200)
    const [first] = body.list.items
    expect(first).toBeDefined()
    expect(first).not.toHaveProperty('reservations')
    expect(first).not.toHaveProperty('reservedBy')
  })

  it('is reachable without an Authorization header (no auth middleware)', async () => {
    vi.mocked(db.query.lists.findFirst).mockResolvedValueOnce(PUBLIC_LIST_ROW)

    const response = await apiRequest(`/v1/public/lists/${LIST_SLUG}`)

    expect(response.status).toBe(200)
    expect(vi.mocked(db.query.accessTokens.findFirst)).not.toHaveBeenCalled()
  })

  it('is reachable even when the caller sends a stale bearer token (no auth evaluated)', async () => {
    vi.mocked(db.query.lists.findFirst).mockResolvedValueOnce(PUBLIC_LIST_ROW)

    const response = await apiRequest(`/v1/public/lists/${LIST_SLUG}`, {
      token: 'any-stale-token',
    })

    expect(response.status).toBe(200)
    expect(vi.mocked(db.query.accessTokens.findFirst)).not.toHaveBeenCalled()
  })
})
