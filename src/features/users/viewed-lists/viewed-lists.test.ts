import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Mock } from 'vitest'
import type { SQL } from 'drizzle-orm'
import { PgDialect } from 'drizzle-orm/pg-core'
import { ListUserRoles, ListVisibilities, UserRoles } from '@keimelion/sdk/enums'
import type { ListUserRole, UserRole } from '@keimelion/sdk/enums'
import { usersListViewedListsResponseSchema } from '@keimelion/sdk/schemas'
import { env } from '../../../config/env.js'
import { db } from '../../../db/client.js'
import { apiRequest } from '../../../shared/test/api-request.js'
import { generateTestToken, makeAccessTokenEntry } from '../../../shared/test/auth.js'

const VIEWER_USER = {
  id: '00000000-0000-0000-0000-000000000001',
  email: 'viewer@example.com',
  username: 'viewer',
  role: UserRoles.USER as UserRole,
  emailVerifiedAt: new Date('2026-01-02'),
  deletedAt: null as Date | null,
  bannedAt: null as Date | null,
  createdAt: new Date('2026-01-01'),
  updatedAt: new Date('2026-01-01'),
  avatarImage: null,
}

const OWNER_USER = {
  ...VIEWER_USER,
  id: '00000000-0000-0000-0000-000000000002',
  email: 'owner@example.com',
  username: 'owner',
}

const BAN_DATE = new Date('2026-12-01')
const BASE_PATH = '/v1/users/me/viewed-lists'
const SLUG = 'birthday-abc'
const PG_FOREIGN_KEY_VIOLATION = '23503'

const LIST = {
  id: '00000000-0000-0000-0000-000000000010',
  occasionTypeId: null,
  eventDate: '2026-12-25',
  title: 'Birthday',
  slug: SLUG,
  description: null,
  visibility: ListVisibilities.PUBLIC as string,
  isInspiration: false,
  personalNote: null,
  createdAt: new Date('2026-01-01'),
  updatedAt: new Date('2026-01-01'),
}

interface Member {
  userId: string
  role: ListUserRole
  user: typeof VIEWER_USER
}

const OWNER_MEMBER: Member = {
  userId: OWNER_USER.id,
  role: ListUserRoles.OWNER,
  user: OWNER_USER,
}

const dialect = new PgDialect()

function listRow(listUsers: Member[], overrides: object = {}): object {
  return { ...LIST, ...overrides, listUsers, listTags: [], listItems: [] }
}

async function authenticate(): Promise<string> {
  vi.mocked(db.query.accessTokens.findFirst).mockResolvedValue(makeAccessTokenEntry(VIEWER_USER.id))
  vi.mocked(db.query.users.findFirst).mockResolvedValue(VIEWER_USER as never)
  return generateTestToken(VIEWER_USER.id)
}

function mockUpsert(error: Error | null = null): {
  values: Mock
  onConflictDoUpdate: Mock
} {
  const onConflictDoUpdate = vi.fn(() =>
    error === null ? Promise.resolve() : Promise.reject(error),
  )
  const values = vi.fn().mockReturnValueOnce({ onConflictDoUpdate })
  vi.mocked(db.insert).mockReturnValueOnce({ values } as never)
  return { values, onConflictDoUpdate }
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('GET /v1/users/me/viewed-lists', () => {
  function mockCount(total: number): Mock {
    const where = vi.fn()
    const chain = {
      from: vi.fn(),
      where,
      then: (resolve: (value: { count: number }[]) => unknown): unknown =>
        Promise.resolve([{ count: total }]).then(resolve),
      getSQL: vi.fn(),
    }
    chain.from.mockReturnValue(chain)
    where.mockReturnValue(chain)
    vi.mocked(db.select).mockReturnValue(chain as never)
    return where
  }

  it('returns the public detail of the viewed lists, without the rights or members of a contributor', async () => {
    const token = await authenticate()
    vi.mocked(db.query.listUsers.findMany).mockResolvedValueOnce([
      { list: listRow([OWNER_MEMBER]) },
    ] as never)
    mockCount(1)

    const response = await apiRequest(`${BASE_PATH}?page=1&limit=10`, { token })

    const raw = (await response.json()) as { items: object[] }
    const body = usersListViewedListsResponseSchema.parse(raw)
    expect(response.status).toBe(200)
    expect(body.pagination.total).toBe(1)
    expect(body.items[0]?.slug).toBe(SLUG)
    expect(body.items[0]?.owner).toEqual({ id: OWNER_USER.id, username: 'owner', avatar: null })
    expect(raw.items[0]).not.toHaveProperty('visibility')
    expect(raw.items[0]).not.toHaveProperty('collaborators')
    expect(JSON.stringify(raw)).not.toContain(OWNER_USER.email)
  })

  it('asks for the viewer rows of the caller, last opened first', async () => {
    const token = await authenticate()
    mockCount(0)

    await apiRequest(`${BASE_PATH}?page=3&limit=10`, { token })

    const query = vi.mocked(db.query.listUsers.findMany).mock.calls[0]?.[0]
    const [first] = query?.orderBy as [SQL]
    const { sql, params } = dialect.sqlToQuery(query?.where as SQL)
    expect(sql).toContain('"list_users"."user_id" = $1 and "list_users"."role" = $2')
    expect(params.slice(0, 2)).toEqual([VIEWER_USER.id, 'viewer'])
    expect(dialect.sqlToQuery(first).sql).toBe('"list_users"."updated_at" desc')
    expect(query).toMatchObject({ limit: 10, offset: 20 })
  })

  it('only hydrates the owner and the editors of a list', async () => {
    const token = await authenticate()
    mockCount(0)

    await apiRequest(BASE_PATH, { token })

    const query = vi.mocked(db.query.listUsers.findMany).mock.calls[0]?.[0] as unknown as {
      with: { list: { with: { listUsers: { where: SQL } } } }
    }
    const where = dialect.sqlToQuery(query.with.list.with.listUsers.where)
    expect(where.params).toEqual(['owner', 'editor'])
  })

  it('returns 401 without a token', async () => {
    expect((await apiRequest(BASE_PATH)).status).toBe(401)
  })

  it('returns 422 on an invalid page', async () => {
    const token = await authenticate()

    expect((await apiRequest(`${BASE_PATH}?page=0`, { token })).status).toBe(422)
  })
})

describe('PUT /v1/users/me/viewed-lists/:slug', () => {
  afterEach(() => {
    env.INSPIRATION_OWNER_USER_ID = null
  })

  async function putViewedList(slug = SLUG): Promise<Response> {
    return apiRequest(`${BASE_PATH}/${slug}`, { method: 'PUT', token: await authenticate() })
  }

  it('records the list, and an opening again only refreshes a viewer row', async () => {
    vi.mocked(db.query.lists.findFirst).mockResolvedValueOnce(listRow([OWNER_MEMBER]) as never)
    const { values, onConflictDoUpdate } = mockUpsert()

    const response = await putViewedList()

    const config = onConflictDoUpdate.mock.calls[0]?.[0] as { set: object; setWhere: SQL }
    const setWhere = dialect.sqlToQuery(config.setWhere)
    expect(response.status).toBe(204)
    expect(values).toHaveBeenCalledWith({
      listId: LIST.id,
      userId: VIEWER_USER.id,
      role: 'viewer',
    })
    expect(config.set).toEqual({ updatedAt: expect.any(Date) as Date })
    expect(setWhere.sql).toBe('"list_users"."role" = $1')
    expect(setWhere.params).toEqual(['viewer'])
  })

  it.each([ListUserRoles.OWNER, ListUserRoles.EDITOR])(
    'answers 204 and records nothing for the %s of the list',
    async (role) => {
      const member = { userId: VIEWER_USER.id, role, user: VIEWER_USER }
      vi.mocked(db.query.lists.findFirst).mockResolvedValueOnce(
        listRow([OWNER_MEMBER, member]) as never,
      )

      const response = await putViewedList()

      expect(response.status).toBe(204)
      expect(db.insert).not.toHaveBeenCalled()
    },
  )

  it('answers 204 and records nothing for an inspiration list', async () => {
    env.INSPIRATION_OWNER_USER_ID = OWNER_USER.id
    vi.mocked(db.query.lists.findFirst).mockResolvedValueOnce(listRow([OWNER_MEMBER]) as never)

    const response = await putViewedList()

    expect(response.status).toBe(204)
    expect(db.insert).not.toHaveBeenCalled()
  })

  it('answers 204 and records nothing for a creator list published to inspiration', async () => {
    const creatorMember = { ...OWNER_MEMBER, user: { ...OWNER_USER, role: UserRoles.CREATOR } }
    vi.mocked(db.query.lists.findFirst).mockResolvedValueOnce(
      listRow([creatorMember], { isInspiration: true }) as never,
    )

    const response = await putViewedList()

    expect(response.status).toBe(204)
    expect(db.insert).not.toHaveBeenCalled()
  })

  it.each([
    ['an unknown list', undefined],
    ['a private list', listRow([OWNER_MEMBER], { visibility: ListVisibilities.PRIVATE })],
    [
      'a list of a banned owner',
      listRow([{ ...OWNER_MEMBER, user: { ...OWNER_USER, bannedAt: BAN_DATE } }]),
    ],
    [
      'a private list already viewed',
      listRow(
        [OWNER_MEMBER, { userId: VIEWER_USER.id, role: ListUserRoles.VIEWER, user: VIEWER_USER }],
        { visibility: ListVisibilities.PRIVATE },
      ),
    ],
  ])('returns 404 for %s', async (_label, row) => {
    vi.mocked(db.query.lists.findFirst).mockResolvedValueOnce(row as never)

    const response = await putViewedList()

    expect(response.status).toBe(404)
    expect(db.insert).not.toHaveBeenCalled()
  })

  it('returns 404 when the list is deleted while it is recorded', async () => {
    vi.mocked(db.query.lists.findFirst).mockResolvedValueOnce(listRow([OWNER_MEMBER]) as never)
    mockUpsert(Object.assign(new Error('fk'), { code: PG_FOREIGN_KEY_VIOLATION }))

    expect((await putViewedList()).status).toBe(404)
  })

  it('returns 401 without a token', async () => {
    expect((await apiRequest(`${BASE_PATH}/${SLUG}`, { method: 'PUT' })).status).toBe(401)
  })

  it('returns 422 when the slug is malformed', async () => {
    expect((await putViewedList('Not_A_Slug')).status).toBe(422)
  })
})

describe('DELETE /v1/users/me/viewed-lists/:slug', () => {
  it("deletes only the caller's viewer row and answers 204", async () => {
    const token = await authenticate()
    const where = vi.fn().mockResolvedValueOnce([])
    vi.mocked(db.delete).mockReturnValueOnce({ where } as never)

    const response = await apiRequest(`${BASE_PATH}/${SLUG}`, { method: 'DELETE', token })

    const { sql, params } = dialect.sqlToQuery(where.mock.calls[0]?.[0] as SQL)
    expect(response.status).toBe(204)
    expect(sql).toContain('"list_users"."user_id" = $1 and "list_users"."role" = $2')
    expect(params.slice(0, 2)).toEqual([VIEWER_USER.id, 'viewer'])
    expect(db.delete).toHaveBeenCalledOnce()
  })

  it('returns 401 without a token', async () => {
    expect((await apiRequest(`${BASE_PATH}/${SLUG}`, { method: 'DELETE' })).status).toBe(401)
  })
})
