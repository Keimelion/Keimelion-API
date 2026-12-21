import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import type { Mock } from 'vitest'
import { db } from '../../db/client.js'
import { env } from '../../config/env.js'
import { lists } from '../../db/entities/lists/lists.schema.js'
import { listUsers } from '../../db/entities/list-users/list-users.schema.js'
import { listItems } from '../../db/entities/list-items/list-items.schema.js'
import { listTags } from '../../db/entities/list-tags/list-tags.schema.js'
import { apiRequest } from '../../shared/test/api-request.js'
import { generateTestToken, makeAccessTokenEntry } from '../../shared/test/auth.js'
import { listsDuplicateResponseSchema, MAX_LIST_TITLE_LENGTH } from '@keimelion/sdk/schemas'
import { ListUserRoles } from '@keimelion/sdk/enums'
import type { ListUserRole } from '@keimelion/sdk/enums'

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
  avatarImage: null,
  cgvAcceptedAt: new Date('2024-01-01'),
  isMarketingOptedIn: false,
  isGiftReservedEmailOptedIn: false,
  locale: 'en' as const,
  defaultCurrencyCode: 'EUR',
  emailVerifyTokenHash: null,
  emailVerifyTokenExpiresAt: null,
  emailVerifiedAt: new Date('2024-01-02'),
  passwordResetTokenHash: null,
  passwordResetTokenExpiresAt: null,
  lastActiveAt: null,
  activatedAt: new Date('2024-01-01'),
  userStatus: 'active' as const,
  deletedAt: null,
  bannedAt: null,
  banReason: null,
  createdAt: new Date('2024-01-01'),
  updatedAt: new Date('2024-01-01'),
}

const OTHER_USER = {
  ...AUTH_USER,
  id: '00000000-0000-0000-0000-000000000002',
  email: 'other@example.com',
}

const SOURCE_LIST_ID = '00000000-0000-0000-0000-000000000010'
const NEW_LIST_ID = '00000000-0000-0000-0000-000000000011'
const OCCASION_TYPE_ID = '00000000-0000-0000-0000-000000000050'
const FIRST_ITEM_ID = '00000000-0000-0000-0000-000000000020'
const SECOND_ITEM_ID = '00000000-0000-0000-0000-000000000021'
const TAG_ID = '00000000-0000-0000-0000-000000000060'
const DUPLICATE_PATH = `/v1/lists/${SOURCE_LIST_ID}/duplicate`

const SOURCE_LIST = {
  id: SOURCE_LIST_ID,
  occasionTypeId: OCCASION_TYPE_ID,
  eventDate: '2026-12-25',
  title: 'Birthday',
  slug: 'birthday-abc123',
  description: 'Things I would love',
  visibility: 'public' as const,
  isInspiration: false,
  personalNote: null,
  createdAt: new Date('2024-01-01'),
  updatedAt: new Date('2024-01-01'),
}

const SOURCE_ITEMS = [
  {
    itemId: FIRST_ITEM_ID,
    quantityDesired: 2,
    creatorNote: 'Size M',
    customName: 'Blue sweater',
    customUrl: null,
  },
  {
    itemId: SECOND_ITEM_ID,
    quantityDesired: 1,
    creatorNote: null,
    customName: null,
    customUrl: 'https://shop.example/book',
  },
]

const TAG_ROW = {
  id: TAG_ID,
  name: 'Gaming',
  slug: 'gaming',
  createdByUserId: null,
  createdAt: new Date('2024-01-01'),
  updatedAt: new Date('2024-01-01'),
}

interface InsertCalls {
  list: Mock
  listItems: Mock
  listTags: Mock
}

function membership(user: typeof AUTH_USER, role: ListUserRole): object {
  return {
    id: `membership-${user.id}`,
    listId: SOURCE_LIST_ID,
    userId: user.id,
    role,
    user,
    createdAt: new Date('2024-01-01'),
    updatedAt: new Date('2024-01-01'),
  }
}

function sourceRow(members: object[], overrides: object = {}, tagLinks: object[] = []): object {
  return { ...SOURCE_LIST, ...overrides, listUsers: members, listTags: tagLinks }
}

function mockAuth(): void {
  vi.mocked(db.query.accessTokens.findFirst).mockResolvedValue(makeAccessTokenEntry(AUTH_USER.id))
  vi.mocked(db.query.users.findFirst).mockResolvedValue(AUTH_USER)
}

function mockSource(row: object | undefined): void {
  vi.mocked(db.query.lists.findFirst).mockResolvedValueOnce(row as never)
}

function mockInserts(): InsertCalls {
  const calls: InsertCalls = { list: vi.fn(), listItems: vi.fn(), listTags: vi.fn() }
  vi.mocked(db.insert).mockImplementation(((table: unknown) => ({
    values: (values: unknown) => {
      if (table === lists) {
        calls.list(values)
        return {
          returning: () =>
            Promise.resolve([
              {
                ...SOURCE_LIST,
                ...(values as object),
                id: NEW_LIST_ID,
                createdAt: new Date(),
                updatedAt: new Date(),
              },
            ]),
        }
      }
      if (table === listUsers) {
        const row = {
          ...(values as object),
          id: 'new-membership',
          createdAt: new Date(),
          updatedAt: new Date(),
        }
        return { returning: () => Promise.resolve([row]) }
      }
      if (table === listItems) calls.listItems(values)
      if (table === listTags) calls.listTags(values)
      return Promise.resolve([])
    },
  })) as never)
  return calls
}

async function postDuplicate(
  body: unknown = {},
  headers: Record<string, string> = {},
): Promise<Response> {
  const token = await generateTestToken(AUTH_USER.id)
  return apiRequest(DUPLICATE_PATH, { method: 'POST', token, body, headers })
}

describe('POST /v1/lists/:id/duplicate', () => {
  beforeEach(() => {
    mockAuth()
  })

  describe('from a list of the caller', () => {
    it('creates a private copy owned by the caller with the items in order and a "(copy)" title', async () => {
      mockSource(sourceRow([membership(AUTH_USER, ListUserRoles.OWNER)]))
      vi.mocked(db.query.listItems.findMany).mockResolvedValueOnce(SOURCE_ITEMS as never)
      const inserts = mockInserts()

      const response = await postDuplicate()

      expect(response.status).toBe(201)
      const body = listsDuplicateResponseSchema.parse(await response.json())
      expect(body.list.id).toBe(NEW_LIST_ID)
      expect(body.list.title).toBe('Birthday (copy)')
      expect(body.list.owner?.id).toBe(AUTH_USER.id)
      expect(inserts.list).toHaveBeenCalledWith(
        expect.objectContaining({
          title: 'Birthday (copy)',
          description: SOURCE_LIST.description,
          occasionTypeId: OCCASION_TYPE_ID,
          eventDate: null,
        }),
      )
      expect(inserts.list.mock.calls[0]?.[0]).not.toHaveProperty('visibility')
      expect(inserts.listItems).toHaveBeenCalledWith([
        {
          listId: NEW_LIST_ID,
          itemId: FIRST_ITEM_ID,
          quantityDesired: 2,
          sortOrder: 0,
          creatorNote: 'Size M',
          customName: 'Blue sweater',
          customUrl: null,
          addedByUserId: AUTH_USER.id,
        },
        {
          listId: NEW_LIST_ID,
          itemId: SECOND_ITEM_ID,
          quantityDesired: 1,
          sortOrder: 1,
          creatorNote: null,
          customName: null,
          customUrl: 'https://shop.example/book',
          addedByUserId: AUTH_USER.id,
        },
      ])
    })

    it('localizes the copy suffix from Accept-Language', async () => {
      mockSource(sourceRow([membership(AUTH_USER, ListUserRoles.OWNER)]))
      mockInserts()

      const response = await postDuplicate({}, { 'Accept-Language': 'fr-FR' })

      const body = listsDuplicateResponseSchema.parse(await response.json())
      expect(body.list.title).toBe('Birthday (copie)')
    })

    it('keeps the copy title within the maximum length', async () => {
      mockSource(
        sourceRow([membership(AUTH_USER, ListUserRoles.OWNER)], {
          title: 'a'.repeat(MAX_LIST_TITLE_LENGTH),
        }),
      )
      const inserts = mockInserts()

      await postDuplicate()

      const { title } = inserts.list.mock.calls[0]?.[0] as { title: string }
      expect(title).toHaveLength(MAX_LIST_TITLE_LENGTH)
      expect(title.endsWith(' (copy)')).toBe(true)
    })

    it('uses the title chosen in the request', async () => {
      mockSource(sourceRow([membership(AUTH_USER, ListUserRoles.OWNER)]))
      const inserts = mockInserts()

      const response = await postDuplicate({ title: '  Birthday 2027  ' })

      expect(response.status).toBe(201)
      expect(inserts.list).toHaveBeenCalledWith(expect.objectContaining({ title: 'Birthday 2027' }))
    })

    it('lets an editor duplicate the list and keeps the notes', async () => {
      mockSource(
        sourceRow(
          [
            membership(OTHER_USER, ListUserRoles.OWNER),
            membership(AUTH_USER, ListUserRoles.EDITOR),
          ],
          { visibility: 'private' },
        ),
      )
      vi.mocked(db.query.listItems.findMany).mockResolvedValueOnce(SOURCE_ITEMS as never)
      const inserts = mockInserts()

      const response = await postDuplicate()

      expect(response.status).toBe(201)
      expect(inserts.listItems.mock.calls[0]?.[0]).toEqual(
        expect.arrayContaining([expect.objectContaining({ creatorNote: 'Size M' })]),
      )
    })

    it('copies the list tags', async () => {
      const tagLink = {
        listId: SOURCE_LIST_ID,
        tagId: TAG_ID,
        tag: TAG_ROW,
        createdAt: new Date('2024-01-01'),
      }
      mockSource(sourceRow([membership(AUTH_USER, ListUserRoles.OWNER)], {}, [tagLink]))
      const inserts = mockInserts()
      vi.mocked(db.delete).mockReturnValue({ where: vi.fn().mockResolvedValue([]) } as never)
      vi.mocked(db.query.lists.findFirst).mockResolvedValueOnce({
        ...SOURCE_LIST,
        id: NEW_LIST_ID,
        title: 'Birthday (copy)',
        visibility: 'private',
        eventDate: null,
        listUsers: [membership(AUTH_USER, ListUserRoles.OWNER)],
        listTags: [{ ...tagLink, listId: NEW_LIST_ID }],
      } as never)

      const response = await postDuplicate()

      const body = listsDuplicateResponseSchema.parse(await response.json())
      expect(inserts.listTags).toHaveBeenCalledWith([{ listId: NEW_LIST_ID, tagId: TAG_ID }])
      expect(body.list.tags.map((tag) => tag.slug)).toEqual(['gaming'])
    })

    it('writes no list item for an empty list', async () => {
      mockSource(sourceRow([membership(AUTH_USER, ListUserRoles.OWNER)]))
      const inserts = mockInserts()

      const response = await postDuplicate()

      expect(response.status).toBe(201)
      expect(inserts.listItems).not.toHaveBeenCalled()
    })
  })

  describe('from an inspiration list', () => {
    beforeEach(() => {
      env.INSPIRATION_OWNER_USER_ID = OTHER_USER.id
    })

    afterEach(() => {
      env.INSPIRATION_OWNER_USER_ID = null
    })

    it('copies a public inspiration list under its own title, without the owner notes', async () => {
      mockSource(sourceRow([membership(OTHER_USER, ListUserRoles.OWNER)]))
      vi.mocked(db.query.listItems.findMany).mockResolvedValueOnce(SOURCE_ITEMS as never)
      const inserts = mockInserts()

      const response = await postDuplicate()

      expect(response.status).toBe(201)
      const body = listsDuplicateResponseSchema.parse(await response.json())
      expect(body.list.title).toBe('Birthday')
      expect(body.list.owner?.id).toBe(AUTH_USER.id)
      const copiedItems = inserts.listItems.mock.calls[0]?.[0] as {
        creatorNote: string | null
        addedByUserId: string
      }[]
      expect(copiedItems.map((item) => item.creatorNote)).toEqual([null, null])
      expect(copiedItems.every((item) => item.addedByUserId === AUTH_USER.id)).toBe(true)
    })

    it('answers 404 for a private inspiration list', async () => {
      mockSource(
        sourceRow([membership(OTHER_USER, ListUserRoles.OWNER)], { visibility: 'private' }),
      )
      const inserts = mockInserts()

      const response = await postDuplicate()

      expect(response.status).toBe(404)
      expect(inserts.list).not.toHaveBeenCalled()
    })

    it('answers 404 when the inspiration account is banned', async () => {
      mockSource(
        sourceRow([
          membership(
            { ...OTHER_USER, bannedAt: new Date('2024-06-01') } as never,
            ListUserRoles.OWNER,
          ),
        ]),
      )

      const response = await postDuplicate()

      expect(response.status).toBe(404)
    })
  })

  describe('from a creator inspiration list', () => {
    const CREATOR = { ...OTHER_USER, role: 'creator' as const }
    const PUBLISHED = { isInspiration: true, personalNote: 'My picks' }

    it('copies the items without the owner notes, never the flag nor the personal note', async () => {
      mockSource(sourceRow([membership(CREATOR as never, ListUserRoles.OWNER)], PUBLISHED))
      vi.mocked(db.query.listItems.findMany).mockResolvedValueOnce(SOURCE_ITEMS as never)
      const inserts = mockInserts()

      const response = await postDuplicate()

      expect(response.status).toBe(201)
      const body = listsDuplicateResponseSchema.parse(await response.json())
      expect(body.list).toMatchObject({
        title: 'Birthday',
        isInspiration: false,
        personalNote: null,
      })
      expect(inserts.list.mock.calls[0]?.[0]).not.toHaveProperty('isInspiration')
      expect(inserts.list.mock.calls[0]?.[0]).not.toHaveProperty('personalNote')
      const copiedItems = inserts.listItems.mock.calls[0]?.[0] as { creatorNote: string | null }[]
      expect(copiedItems.map((item) => item.creatorNote)).toEqual([null, null])
    })

    it('never copies the flag nor the personal note when the creator duplicates their own list', async () => {
      mockSource(sourceRow([membership(AUTH_USER, ListUserRoles.OWNER)], PUBLISHED))
      vi.mocked(db.query.listItems.findMany).mockResolvedValueOnce(SOURCE_ITEMS as never)
      const inserts = mockInserts()

      const response = await postDuplicate()

      expect(response.status).toBe(201)
      expect(inserts.list.mock.calls[0]?.[0]).not.toHaveProperty('isInspiration')
      expect(inserts.list.mock.calls[0]?.[0]).not.toHaveProperty('personalNote')
    })

    it.each([
      ['not published', CREATOR, { isInspiration: false }],
      ['owned by an account that is no longer a creator', OTHER_USER, PUBLISHED],
      ['owned by a banned creator', { ...CREATOR, bannedAt: new Date('2024-06-01') }, PUBLISHED],
    ])('answers 404 for a public creator list %s', async (_case, owner, overrides) => {
      mockSource(sourceRow([membership(owner as never, ListUserRoles.OWNER)], overrides))
      const inserts = mockInserts()

      const response = await postDuplicate()

      expect(response.status).toBe(404)
      expect(inserts.list).not.toHaveBeenCalled()
    })
  })

  describe('refusals', () => {
    it.each([
      ['a public list of someone else', sourceRow([membership(OTHER_USER, ListUserRoles.OWNER)])],
      [
        'a private list of someone else',
        sourceRow([membership(OTHER_USER, ListUserRoles.OWNER)], { visibility: 'private' }),
      ],
      [
        'a list the caller only views',
        sourceRow([
          membership(OTHER_USER, ListUserRoles.OWNER),
          membership(AUTH_USER, ListUserRoles.VIEWER),
        ]),
      ],
      ['an unknown list', undefined],
    ])('answers 404 NOT_FOUND for %s and writes nothing', async (_label, row) => {
      mockSource(row)
      const inserts = mockInserts()

      const response = await postDuplicate()

      const body = (await response.json()) as { code: string }
      expect(response.status).toBe(404)
      expect(body.code).toBe('NOT_FOUND')
      expect(inserts.list).not.toHaveBeenCalled()
    })

    it.each([{ title: '' }, { title: 'Birthday', eventDate: '2027-01-01' }])(
      'answers 422 for the body %j',
      async (body) => {
        const response = await postDuplicate(body)

        expect(response.status).toBe(422)
      },
    )

    it('answers 422 for a malformed list id', async () => {
      const token = await generateTestToken(AUTH_USER.id)

      const response = await apiRequest('/v1/lists/not-a-uuid/duplicate', {
        method: 'POST',
        token,
        body: {},
      })

      expect(response.status).toBe(422)
    })

    it('answers 401 without a session', async () => {
      const response = await apiRequest(DUPLICATE_PATH, { method: 'POST', body: {} })

      expect(response.status).toBe(401)
    })
  })
})
