import { describe, it, expect, vi, beforeEach } from 'vitest'
import { getTableConfig, PgDialect } from 'drizzle-orm/pg-core'
import { db } from '../../db/client.js'
import { listItems } from '../../db/entities/list-items/list-items.schema.js'
import { apiRequest } from '../../shared/test/api-request.js'
import { generateTestToken, makeAccessTokenEntry } from '../../shared/test/auth.js'
import { ItemStatuses } from '@keimelion/sdk/enums'
import {
  listItemsUpdateResponseSchema,
  MAX_CUSTOM_NAME_LENGTH,
  MAX_QUANTITY_DESIRED,
  MAX_SOURCE_URL_LENGTH,
  messageResponseSchema,
} from '@keimelion/sdk/schemas'

const AUTH_USER = {
  id: '00000000-0000-0000-0000-000000000001',
  email: 'user@example.com',
  username: 'testuser',
  firstName: null,
  lastName: null,
  passwordHash: 'hashed',
  authProvider: 'email' as const,
  role: 'user' as const,
  avatarImageId: null,
  cgvAcceptedAt: new Date('2024-01-01'),
  isMarketingOptedIn: false,
  isGiftReservedEmailOptedIn: false,
  locale: 'fr' as const,
  defaultCurrencyCode: 'USD',
  emailVerifyTokenHash: null,
  emailVerifyTokenExpiresAt: null,
  emailVerifiedAt: new Date('2024-01-02'),
  passwordResetTokenHash: null,
  passwordResetTokenExpiresAt: null,
  pendingEmail: null,
  emailChangeTokenHash: null,
  emailChangeTokenExpiresAt: null,
  lastActiveAt: null,
  activatedAt: new Date('2024-01-01'),
  userStatus: 'active' as const,
  deletedAt: null,
  bannedAt: null,
  banReason: null,
  createdAt: new Date('2024-01-01'),
  updatedAt: new Date('2024-01-01'),
}

const LIST_ID = '00000000-0000-0000-0000-000000000010'
const ITEM_ID = '00000000-0000-0000-0000-000000000020'
const LIST_ITEM_ID = '00000000-0000-0000-0000-000000000030'

const MOCK_LIST = {
  id: LIST_ID,
  occasionTypeId: null,
  eventDate: null,
  title: 'My Wishlist',
  description: null,
  visibility: 'public' as const,
  isInspiration: false,
  coverImageId: null,
  coverImage: null,
  personalNote: null,
  language: null,
  createdAt: new Date('2024-01-01'),
  updatedAt: new Date('2024-01-01'),
}

const MOCK_LIST_ITEM = {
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
}

const CUSTOM_NAME = 'Blue headphones for the office'
const TOO_LONG_CUSTOM_NAME = 'a'.repeat(MAX_CUSTOM_NAME_LENGTH + 1)
const CUSTOM_URL = 'https://tiny-shop.example/product/42?ref=newsletter'

const ACCESS_TOKEN_ENTRY = makeAccessTokenEntry(AUTH_USER.id)

function mockAuthChain(): void {
  vi.mocked(db.query.accessTokens.findFirst).mockResolvedValue(ACCESS_TOKEN_ENTRY)
  vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(AUTH_USER)
}

function mockUpdateReturning(row: object): ReturnType<typeof vi.fn> {
  const set = vi.fn().mockReturnValueOnce({
    where: vi.fn().mockReturnValueOnce({ returning: vi.fn().mockResolvedValueOnce([row]) }),
  })
  vi.mocked(db.update).mockReturnValueOnce({ set } as never)
  return set
}

function mockListItemOwnershipChain(): void {
  vi.mocked(db.query.listItems.findFirst).mockResolvedValue(MOCK_LIST_ITEM as never)
  vi.mocked(db.query.lists.findFirst).mockResolvedValueOnce({
    ...MOCK_LIST,
    listUsers: [{ userId: AUTH_USER.id, role: 'owner' as const, user: AUTH_USER }],
  } as never)
}

describe('POST /v1/list-items', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('returns 404 because items are added through POST /v1/lists/:id/items', async () => {
    const token = await generateTestToken(AUTH_USER.id)
    mockAuthChain()

    const response = await apiRequest('/v1/list-items', {
      method: 'POST',
      token,
      body: { listId: LIST_ID, itemId: ITEM_ID },
    })

    expect(response.status).toBe(404)
    expect(vi.mocked(db.insert)).not.toHaveBeenCalled()
  })
})

describe('PATCH /v1/list-items/:id', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('returns 200 with updated list item', async () => {
    const token = await generateTestToken(AUTH_USER.id)
    mockAuthChain()
    mockListItemOwnershipChain()

    const updatedListItem = { ...MOCK_LIST_ITEM, quantityDesired: 3 }
    vi.mocked(db.update).mockReturnValueOnce({
      set: vi.fn().mockReturnValueOnce({
        where: vi.fn().mockReturnValueOnce({
          returning: vi.fn().mockResolvedValueOnce([updatedListItem]),
        }),
      }),
    } as never)

    const response = await apiRequest(`/v1/list-items/${LIST_ITEM_ID}`, {
      method: 'PATCH',
      token,
      body: { quantityDesired: 3 },
    })

    const body = (await response.json()) as { listItem: { quantityDesired: number } }
    listItemsUpdateResponseSchema.parse(body)
    expect(response.status).toBe(200)
    expect(body.listItem.quantityDesired).toBe(3)
  })

  it('flips itemStatus from reserved to available when quantityDesired is raised above the reserved total', async () => {
    const token = await generateTestToken(AUTH_USER.id)
    mockAuthChain()
    mockListItemOwnershipChain()
    mockUpdateReturning({ ...MOCK_LIST_ITEM, quantityDesired: 3, quantityReservedTotal: 2 })

    const response = await apiRequest(`/v1/list-items/${LIST_ITEM_ID}`, {
      method: 'PATCH',
      token,
      body: { quantityDesired: 3 },
    })

    const body = listItemsUpdateResponseSchema.parse(await response.json())
    expect(response.status).toBe(200)
    expect(body.listItem).toMatchObject({
      quantityDesired: 3,
      quantityReservedTotal: 2,
      itemStatus: ItemStatuses.AVAILABLE,
    })
  })

  it('flips itemStatus from available to reserved when quantityDesired is lowered below the reserved total', async () => {
    const token = await generateTestToken(AUTH_USER.id)
    mockAuthChain()
    mockListItemOwnershipChain()
    mockUpdateReturning({ ...MOCK_LIST_ITEM, quantityDesired: 1, quantityReservedTotal: 2 })

    const response = await apiRequest(`/v1/list-items/${LIST_ITEM_ID}`, {
      method: 'PATCH',
      token,
      body: { quantityDesired: 1 },
    })

    const body = listItemsUpdateResponseSchema.parse(await response.json())
    expect(response.status).toBe(200)
    expect(body.listItem).toMatchObject({
      quantityDesired: 1,
      quantityReservedTotal: 2,
      itemStatus: ItemStatuses.RESERVED,
    })
  })

  it('returns 200 when updating creatorNote to null', async () => {
    const token = await generateTestToken(AUTH_USER.id)
    mockAuthChain()
    mockListItemOwnershipChain()

    const updatedListItem = { ...MOCK_LIST_ITEM, creatorNote: null }
    vi.mocked(db.update).mockReturnValueOnce({
      set: vi.fn().mockReturnValueOnce({
        where: vi.fn().mockReturnValueOnce({
          returning: vi.fn().mockResolvedValueOnce([updatedListItem]),
        }),
      }),
    } as never)

    const response = await apiRequest(`/v1/list-items/${LIST_ITEM_ID}`, {
      method: 'PATCH',
      token,
      body: { creatorNote: null },
    })

    expect(response.status).toBe(200)
  })

  it('returns 200 and sets the customName', async () => {
    const token = await generateTestToken(AUTH_USER.id)
    mockAuthChain()
    mockListItemOwnershipChain()
    const set = mockUpdateReturning({ ...MOCK_LIST_ITEM, customName: CUSTOM_NAME })

    const response = await apiRequest(`/v1/list-items/${LIST_ITEM_ID}`, {
      method: 'PATCH',
      token,
      body: { customName: CUSTOM_NAME },
    })

    const body = listItemsUpdateResponseSchema.parse(await response.json())
    expect(response.status).toBe(200)
    expect(body.listItem.customName).toBe(CUSTOM_NAME)
    expect(set).toHaveBeenCalledWith({ customName: CUSTOM_NAME })
  })

  it.each([null, '   '])(
    'returns 200 and clears the customName when %j is sent',
    async (customName) => {
      const token = await generateTestToken(AUTH_USER.id)
      mockAuthChain()
      mockListItemOwnershipChain()
      const set = mockUpdateReturning(MOCK_LIST_ITEM)

      const response = await apiRequest(`/v1/list-items/${LIST_ITEM_ID}`, {
        method: 'PATCH',
        token,
        body: { customName },
      })

      const body = listItemsUpdateResponseSchema.parse(await response.json())
      expect(response.status).toBe(200)
      expect(body.listItem.customName).toBeNull()
      expect(set).toHaveBeenCalledWith({ customName: null })
    },
  )

  it('returns 422 when customName exceeds the maximum length', async () => {
    const token = await generateTestToken(AUTH_USER.id)
    mockAuthChain()

    const response = await apiRequest(`/v1/list-items/${LIST_ITEM_ID}`, {
      method: 'PATCH',
      token,
      body: { customName: TOO_LONG_CUSTOM_NAME },
    })

    const body = (await response.json()) as {
      metadata: { issues: { path: string; message: string }[] }
    }
    expect(response.status).toBe(422)
    expect(body.metadata.issues[0]?.path).toBe('customName')
    expect(body.metadata.issues[0]?.message).toBe(
      `customName must be at most ${String(MAX_CUSTOM_NAME_LENGTH)} characters`,
    )
    expect(vi.mocked(db.update)).not.toHaveBeenCalled()
  })

  it('returns 200 and sets the customUrl without looking up the item sources', async () => {
    const token = await generateTestToken(AUTH_USER.id)
    mockAuthChain()
    mockListItemOwnershipChain()
    const set = mockUpdateReturning({ ...MOCK_LIST_ITEM, customUrl: CUSTOM_URL })

    const response = await apiRequest(`/v1/list-items/${LIST_ITEM_ID}`, {
      method: 'PATCH',
      token,
      body: { customUrl: ` ${CUSTOM_URL} ` },
    })

    const body = listItemsUpdateResponseSchema.parse(await response.json())
    expect(response.status).toBe(200)
    expect(body.listItem.customUrl).toBe(CUSTOM_URL)
    expect(set).toHaveBeenCalledWith({ customUrl: CUSTOM_URL })
    expect(vi.mocked(db.query.itemSources.findFirst)).not.toHaveBeenCalled()
  })

  it.each([null, '   '])(
    'returns 200 and clears the customUrl when %j is sent',
    async (customUrl) => {
      const token = await generateTestToken(AUTH_USER.id)
      mockAuthChain()
      mockListItemOwnershipChain()
      const set = mockUpdateReturning(MOCK_LIST_ITEM)

      const response = await apiRequest(`/v1/list-items/${LIST_ITEM_ID}`, {
        method: 'PATCH',
        token,
        body: { customUrl },
      })

      const body = listItemsUpdateResponseSchema.parse(await response.json())
      expect(response.status).toBe(200)
      expect(body.listItem.customUrl).toBeNull()
      expect(set).toHaveBeenCalledWith({ customUrl: null })
    },
  )

  it.each([
    ['is not HTTPS', 'http://tiny-shop.example/product/42'],
    ['is not a URL', 'not a url'],
    [
      'exceeds the maximum length',
      `https://tiny-shop.example/${'a'.repeat(MAX_SOURCE_URL_LENGTH)}`,
    ],
  ])('returns 422 when customUrl %s', async (_label, customUrl) => {
    const token = await generateTestToken(AUTH_USER.id)
    mockAuthChain()

    const response = await apiRequest(`/v1/list-items/${LIST_ITEM_ID}`, {
      method: 'PATCH',
      token,
      body: { customUrl },
    })

    const body = (await response.json()) as {
      metadata: { issues: { path: string; message: string }[] }
    }
    expect(response.status).toBe(422)
    expect(body.metadata.issues[0]?.path).toBe('customUrl')
    expect(vi.mocked(db.update)).not.toHaveBeenCalled()
  })

  it('returns 200 when user is an editor of the list', async () => {
    const token = await generateTestToken(AUTH_USER.id)
    mockAuthChain()
    vi.mocked(db.query.listItems.findFirst).mockResolvedValue(MOCK_LIST_ITEM as never)
    vi.mocked(db.query.lists.findFirst).mockResolvedValueOnce({
      ...MOCK_LIST,
      listUsers: [{ userId: AUTH_USER.id, role: 'editor' as const, user: AUTH_USER }],
      listTags: [],
    } as never)

    const updatedListItem = { ...MOCK_LIST_ITEM, quantityDesired: 5 }
    vi.mocked(db.update).mockReturnValueOnce({
      set: vi.fn().mockReturnValueOnce({
        where: vi.fn().mockReturnValueOnce({
          returning: vi.fn().mockResolvedValueOnce([updatedListItem]),
        }),
      }),
    } as never)

    const response = await apiRequest(`/v1/list-items/${LIST_ITEM_ID}`, {
      method: 'PATCH',
      token,
      body: { quantityDesired: 5 },
    })

    const body = (await response.json()) as { listItem: { quantityDesired: number } }
    expect(response.status).toBe(200)
    expect(body.listItem.quantityDesired).toBe(5)
  })

  it('returns 403 when user is not a contributor of the list', async () => {
    const token = await generateTestToken(AUTH_USER.id)
    mockAuthChain()
    vi.mocked(db.query.listItems.findFirst).mockResolvedValueOnce(MOCK_LIST_ITEM as never)
    vi.mocked(db.query.lists.findFirst).mockResolvedValueOnce({
      ...MOCK_LIST,
      listUsers: [],
      listTags: [],
    } as never)

    const response = await apiRequest(`/v1/list-items/${LIST_ITEM_ID}`, {
      method: 'PATCH',
      token,
      body: { quantityDesired: 3 },
    })

    expect(response.status).toBe(403)
  })

  it('returns 403 without writing when a non-contributor sets the customUrl', async () => {
    const token = await generateTestToken(AUTH_USER.id)
    mockAuthChain()
    vi.mocked(db.query.listItems.findFirst).mockResolvedValueOnce(MOCK_LIST_ITEM as never)
    vi.mocked(db.query.lists.findFirst).mockResolvedValueOnce({
      ...MOCK_LIST,
      listUsers: [],
      listTags: [],
    } as never)

    const response = await apiRequest(`/v1/list-items/${LIST_ITEM_ID}`, {
      method: 'PATCH',
      token,
      body: { customUrl: CUSTOM_URL },
    })

    expect(response.status).toBe(403)
    expect(vi.mocked(db.update)).not.toHaveBeenCalled()
  })

  it('returns 404 when list item does not exist', async () => {
    const token = await generateTestToken(AUTH_USER.id)
    mockAuthChain()
    vi.mocked(db.query.listItems.findFirst).mockResolvedValueOnce(undefined)

    const response = await apiRequest(`/v1/list-items/${LIST_ITEM_ID}`, {
      method: 'PATCH',
      token,
      body: { quantityDesired: 3 },
    })

    expect(response.status).toBe(404)
  })

  it('returns 422 NO_FIELDS_TO_UPDATE when body is empty', async () => {
    const token = await generateTestToken(AUTH_USER.id)
    mockAuthChain()
    mockListItemOwnershipChain()

    const response = await apiRequest(`/v1/list-items/${LIST_ITEM_ID}`, {
      method: 'PATCH',
      token,
      body: {},
    })

    const body = (await response.json()) as { code: string }
    expect(response.status).toBe(422)
    expect(body.code).toBe('NO_FIELDS_TO_UPDATE')
  })

  it('returns 422 when id param is not a uuid', async () => {
    const token = await generateTestToken(AUTH_USER.id)
    vi.mocked(db.query.accessTokens.findFirst).mockResolvedValue(ACCESS_TOKEN_ENTRY)
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(AUTH_USER)

    const response = await apiRequest('/v1/list-items/not-a-uuid', {
      method: 'PATCH',
      token,
      body: { quantityDesired: 1 },
    })

    expect(response.status).toBe(422)
  })

  it('returns 401 when not authenticated', async () => {
    const response = await apiRequest(`/v1/list-items/${LIST_ITEM_ID}`, {
      method: 'PATCH',
      body: { quantityDesired: 1 },
    })

    expect(response.status).toBe(401)
  })
})

describe('DELETE /v1/list-items/:id', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('returns 200 with success message on delete', async () => {
    const token = await generateTestToken(AUTH_USER.id)
    mockAuthChain()
    mockListItemOwnershipChain()

    vi.mocked(db.delete).mockReturnValueOnce({
      where: vi.fn().mockReturnValueOnce({
        returning: vi.fn().mockResolvedValueOnce([MOCK_LIST_ITEM]),
      }),
    } as never)

    const response = await apiRequest(`/v1/list-items/${LIST_ITEM_ID}`, {
      method: 'DELETE',
      token,
    })

    const body = (await response.json()) as { message: string }
    messageResponseSchema.parse(body)
    expect(response.status).toBe(200)
    expect(body.message).toBe('Item removed from list')
  })

  it('returns 200 when user is an editor of the list', async () => {
    const token = await generateTestToken(AUTH_USER.id)
    mockAuthChain()
    vi.mocked(db.query.listItems.findFirst).mockResolvedValueOnce(MOCK_LIST_ITEM as never)
    vi.mocked(db.query.lists.findFirst).mockResolvedValueOnce({
      ...MOCK_LIST,
      listUsers: [{ userId: AUTH_USER.id, role: 'editor' as const, user: AUTH_USER }],
      listTags: [],
    } as never)
    vi.mocked(db.delete).mockReturnValueOnce({
      where: vi.fn().mockReturnValueOnce({
        returning: vi.fn().mockResolvedValueOnce([MOCK_LIST_ITEM]),
      }),
    } as never)

    const response = await apiRequest(`/v1/list-items/${LIST_ITEM_ID}`, {
      method: 'DELETE',
      token,
    })

    expect(response.status).toBe(200)
  })

  it('returns 403 when user is not a contributor of the list', async () => {
    const token = await generateTestToken(AUTH_USER.id)
    mockAuthChain()
    vi.mocked(db.query.listItems.findFirst).mockResolvedValueOnce(MOCK_LIST_ITEM as never)
    vi.mocked(db.query.lists.findFirst).mockResolvedValueOnce({
      ...MOCK_LIST,
      listUsers: [],
    } as never)

    const response = await apiRequest(`/v1/list-items/${LIST_ITEM_ID}`, {
      method: 'DELETE',
      token,
    })

    expect(response.status).toBe(403)
  })

  it('returns 404 when list item does not exist', async () => {
    const token = await generateTestToken(AUTH_USER.id)
    mockAuthChain()
    vi.mocked(db.query.listItems.findFirst).mockResolvedValueOnce(undefined)

    const response = await apiRequest(`/v1/list-items/${LIST_ITEM_ID}`, {
      method: 'DELETE',
      token,
    })

    expect(response.status).toBe(404)
  })

  it('returns 422 when id param is not a uuid', async () => {
    const token = await generateTestToken(AUTH_USER.id)
    vi.mocked(db.query.accessTokens.findFirst).mockResolvedValue(ACCESS_TOKEN_ENTRY)
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(AUTH_USER)

    const response = await apiRequest('/v1/list-items/not-a-uuid', {
      method: 'DELETE',
      token,
    })

    expect(response.status).toBe(422)
  })

  it('returns 401 when not authenticated', async () => {
    const response = await apiRequest(`/v1/list-items/${LIST_ITEM_ID}`, {
      method: 'DELETE',
    })

    expect(response.status).toBe(401)
  })
})

describe('list_items table integrity guarantees', () => {
  const { checks } = getTableConfig(listItems)

  it('bounds quantity_desired between 1 and the SDK maximum', () => {
    const quantityCheck = checks.find((check) => check.name === 'quantity_desired_range_check')

    expect(quantityCheck && new PgDialect().sqlToQuery(quantityCheck.value).sql).toBe(
      `"list_items"."quantity_desired" BETWEEN 1 AND ${String(MAX_QUANTITY_DESIRED)}`,
    )
  })
})
