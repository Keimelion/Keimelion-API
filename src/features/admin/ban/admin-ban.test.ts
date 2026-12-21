import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { SQL } from 'drizzle-orm'
import { PgDialect } from 'drizzle-orm/pg-core'
import { ErrorCode, UserStatuses } from '@keimelion/sdk/enums'
import {
  BAN_REASON_MAX_LENGTH,
  adminUsersBanResponseSchema,
  adminUsersUnbanResponseSchema,
} from '@keimelion/sdk/schemas'
import { db } from '../../../db/client.js'
import { computeInactivityThreshold } from '../../../db/entities/users/users.status.js'
import { apiRequest } from '../../../shared/test/api-request.js'
import { generateTestToken, makeAccessTokenEntry } from '../../../shared/test/auth.js'
import { ADMIN_USER_FIXTURE, makeAdminUser } from '../../../shared/test/fixtures/users.js'
import { logger } from '../../../shared/utils/logger.js'
import type { User } from '../../../db/entities/users/users.schema.js'

vi.mock('../../../shared/utils/logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}))

const NOW = new Date('2026-12-21T12:00:00Z')
const REASON = 'Repeated spam'
const ADMIN_USER = ADMIN_USER_FIXTURE
const MODERATOR_USER = makeAdminUser({
  id: '00000000-0000-0000-0000-000000000003',
  email: 'moderator@example.com',
  username: 'moderator',
  role: 'moderator',
})
const TARGET_USER = makeAdminUser({
  id: '00000000-0000-0000-0000-000000000002',
  email: 'user@example.com',
  username: 'regularuser',
  role: 'user',
})
const BANNED_USER: User = {
  ...TARGET_USER,
  bannedAt: new Date('2026-11-01'),
  banReason: 'Old reason',
  userStatus: UserStatuses.BANNED,
}
const BAN_PATH = `/v1/admin/users/${TARGET_USER.id}/ban`
const UNBAN_PATH = `/v1/admin/users/${TARGET_USER.id}/unban`

interface UpdateMocks {
  set: ReturnType<typeof vi.fn>
  where: ReturnType<typeof vi.fn>
}

function mockUsers(actor: User, target?: User): void {
  vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(actor)
  const row = target && { ...target, avatarImage: null }
  vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(row)
}

function mockUpdate(rows: User[]): UpdateMocks {
  const where = vi.fn().mockReturnValueOnce({ returning: vi.fn().mockResolvedValueOnce(rows) })
  const set = vi.fn().mockReturnValueOnce({ where })
  vi.mocked(db.update).mockReturnValueOnce({ set } as never)
  return { set, where }
}

function mockReservationCount(total: number): void {
  const chain = {
    from: vi.fn().mockReturnThis(),
    where: vi.fn().mockResolvedValueOnce([{ count: total }]),
  }
  vi.mocked(db.select).mockReturnValueOnce(chain as never)
}

function renderQuery(query: unknown): { sql: string; params: unknown[] } {
  return new PgDialect().sqlToQuery(query as SQL)
}

async function patchAs(actor: User, path: string, body?: unknown): Promise<Response> {
  const token = await generateTestToken(actor.id, { role: actor.role })
  return apiRequest(path, { method: 'PATCH', token, ...(body !== undefined && { body }) })
}

async function expectError(response: Response, status: number, code: ErrorCode): Promise<void> {
  const body = (await response.json()) as { code: string }
  expect(response.status).toBe(status)
  expect(body.code).toBe(code)
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(db.query.accessTokens.findFirst).mockResolvedValue(makeAccessTokenEntry(ADMIN_USER.id))
})

describe('PATCH /v1/admin/users/:id/ban', () => {
  it.each([
    ['admin', ADMIN_USER],
    ['moderator', MODERATOR_USER],
  ])('lets a %s ban a user and stores the date, reason and status', async (_role, actor) => {
    mockUsers(actor, TARGET_USER)
    const { set, where } = mockUpdate([{ ...BANNED_USER, bannedAt: NOW, banReason: REASON }])
    mockReservationCount(3)

    const response = await patchAs(actor, BAN_PATH, { reason: ` ${REASON} ` })

    const { user } = adminUsersBanResponseSchema.parse(await response.json())
    const condition = renderQuery(where.mock.calls[0]?.[0])
    expect(response.status).toBe(200)
    expect(user).toMatchObject({
      bannedAt: NOW,
      banReason: REASON,
      status: UserStatuses.BANNED,
      reservationsCount: 3,
    })
    expect(set).toHaveBeenCalledWith({
      bannedAt: expect.any(Date) as Date,
      banReason: REASON,
      userStatus: UserStatuses.BANNED,
    })
    expect(condition.sql).toContain('"users"."role" not in ($2, $3)')
    expect(condition.sql).toContain('"users"."deleted_at" is null')
    expect(condition.params).toEqual([TARGET_USER.id, 'moderator', 'admin'])
  })

  it('bans a creator like a regular user', async () => {
    const creator: User = { ...TARGET_USER, role: 'creator' }
    mockUsers(MODERATOR_USER, creator)
    mockUpdate([{ ...BANNED_USER, role: 'creator', bannedAt: NOW, banReason: REASON }])
    mockReservationCount(0)

    const response = await patchAs(MODERATOR_USER, BAN_PATH, { reason: REASON })

    const { user } = adminUsersBanResponseSchema.parse(await response.json())
    expect(response.status).toBe(200)
    expect(user).toMatchObject({ role: 'creator', status: UserStatuses.BANNED })
  })

  it('logs the action without the reason', async () => {
    mockUsers(MODERATOR_USER, TARGET_USER)
    mockUpdate([BANNED_USER])
    mockReservationCount(0)

    await patchAs(MODERATOR_USER, BAN_PATH, { reason: REASON })

    expect(logger.info).toHaveBeenCalledWith({
      adminId: MODERATOR_USER.id,
      targetUserId: TARGET_USER.id,
      action: 'admin_ban_user',
    })
    expect(JSON.stringify(vi.mocked(logger.info).mock.calls)).not.toContain(REASON)
  })

  it('updates the date and reason of an already banned user', async () => {
    mockUsers(ADMIN_USER, BANNED_USER)
    const { set } = mockUpdate([{ ...BANNED_USER, bannedAt: NOW, banReason: REASON }])
    mockReservationCount(0)

    const response = await patchAs(ADMIN_USER, BAN_PATH, { reason: REASON })

    expect(response.status).toBe(200)
    expect(set).toHaveBeenCalledWith(expect.objectContaining({ banReason: REASON }))
  })

  it.each([
    ['admin', { role: 'admin' as const }],
    ['moderator', { role: 'moderator' as const }],
  ])('returns 403 when the target is a %s', async (_role, overrides) => {
    mockUsers(ADMIN_USER, { ...TARGET_USER, ...overrides })

    const response = await patchAs(ADMIN_USER, BAN_PATH, { reason: REASON })

    await expectError(response, 403, ErrorCode.FORBIDDEN)
    expect(db.update).not.toHaveBeenCalled()
  })

  it.each([
    ['missing', {}],
    ['empty', { reason: '' }],
    ['blank', { reason: '  ' }],
    ['too long', { reason: 'a'.repeat(BAN_REASON_MAX_LENGTH + 1) }],
  ])('returns 422 when the reason is %s', async (_case, body) => {
    mockUsers(ADMIN_USER)

    const response = await patchAs(ADMIN_USER, BAN_PATH, body)

    expect(response.status).toBe(422)
    expect(db.update).not.toHaveBeenCalled()
  })

  it('returns 500 when the account changed before the write', async () => {
    mockUsers(ADMIN_USER, TARGET_USER)
    mockUpdate([])

    const response = await patchAs(ADMIN_USER, BAN_PATH, { reason: REASON })

    await expectError(response, 500, ErrorCode.USER_BAN_FAILED)
    expect(logger.info).not.toHaveBeenCalledWith(
      expect.objectContaining({ action: 'admin_ban_user' }),
    )
  })
})

describe('PATCH /v1/admin/users/:id/unban', () => {
  it.each([
    ['admin', ADMIN_USER],
    ['moderator', MODERATOR_USER],
  ])('lets a %s lift a ban', async (_role, actor) => {
    mockUsers(actor, BANNED_USER)
    mockUpdate([TARGET_USER])
    mockReservationCount(2)

    const response = await patchAs(actor, UNBAN_PATH)

    const { user } = adminUsersUnbanResponseSchema.parse(await response.json())
    expect(response.status).toBe(200)
    expect(user).toMatchObject({
      bannedAt: null,
      banReason: null,
      status: UserStatuses.ACTIVE,
      reservationsCount: 2,
    })
    expect(logger.info).toHaveBeenCalledWith({
      adminId: actor.id,
      targetUserId: TARGET_USER.id,
      action: 'admin_unban_user',
    })
  })

  it('recomputes the status from the row, inactive included, without counting as activity', async () => {
    mockUsers(ADMIN_USER, BANNED_USER)
    const { set, where } = mockUpdate([{ ...TARGET_USER, userStatus: UserStatuses.INACTIVE }])
    mockReservationCount(0)

    const response = await patchAs(ADMIN_USER, UNBAN_PATH)

    const { user } = adminUsersUnbanResponseSchema.parse(await response.json())
    const patch = set.mock.calls[0]?.[0] as Record<string, unknown>
    const status = renderQuery(patch.userStatus)
    const threshold = status.params.find((param) => /^\d{4}-/.test(String(param)))
    const expectedThreshold = computeInactivityThreshold(new Date()).getTime()
    expect(user.status).toBe(UserStatuses.INACTIVE)
    expect(patch).toMatchObject({ bannedAt: null, banReason: null })
    expect(patch).not.toHaveProperty('lastActiveAt')
    expect(status.sql).not.toContain('banned_at')
    expect(status.params).not.toContain(UserStatuses.BANNED)
    expect(status.params).toContain(UserStatuses.INACTIVE)
    expect(Math.abs(new Date(String(threshold)).getTime() - expectedThreshold)).toBeLessThan(60_000)
    expect(renderQuery(where.mock.calls[0]?.[0]).sql).toContain('"users"."deleted_at" is null')
  })

  it('lifts the ban of a creator', async () => {
    mockUsers(MODERATOR_USER, { ...BANNED_USER, role: 'creator' })
    mockUpdate([{ ...TARGET_USER, role: 'creator' }])
    mockReservationCount(0)

    const response = await patchAs(MODERATOR_USER, UNBAN_PATH)

    const { user } = adminUsersUnbanResponseSchema.parse(await response.json())
    expect(response.status).toBe(200)
    expect(user).toMatchObject({ role: 'creator', bannedAt: null, status: UserStatuses.ACTIVE })
  })

  it('returns 200 when the user is not banned', async () => {
    mockUsers(ADMIN_USER, TARGET_USER)
    mockUpdate([TARGET_USER])
    mockReservationCount(0)

    const response = await patchAs(ADMIN_USER, UNBAN_PATH)

    const { user } = adminUsersUnbanResponseSchema.parse(await response.json())
    expect(response.status).toBe(200)
    expect(user.bannedAt).toBeNull()
  })

  it('returns 500 when the account was deleted before the write', async () => {
    mockUsers(ADMIN_USER, BANNED_USER)
    mockUpdate([])

    const response = await patchAs(ADMIN_USER, UNBAN_PATH)

    await expectError(response, 500, ErrorCode.USER_UNBAN_FAILED)
  })
})

describe.each([
  ['ban', { reason: REASON }],
  ['unban', undefined],
])('PATCH /v1/admin/users/:id/%s guards', (action, body) => {
  const buildPath = (id: string): string => `/v1/admin/users/${id}/${action}`

  it('returns 401 without a token', async () => {
    const response = await apiRequest(buildPath(TARGET_USER.id), {
      method: 'PATCH',
      ...(body && { body }),
    })

    expect(response.status).toBe(401)
  })

  it('returns 403 when the caller is a regular user', async () => {
    mockUsers(TARGET_USER)

    const response = await patchAs(TARGET_USER, buildPath(ADMIN_USER.id), body)

    await expectError(response, 403, ErrorCode.FORBIDDEN)
    expect(db.update).not.toHaveBeenCalled()
  })

  it('returns 403 when the caller targets their own account', async () => {
    mockUsers(MODERATOR_USER, MODERATOR_USER)

    const response = await patchAs(MODERATOR_USER, buildPath(MODERATOR_USER.id), body)

    await expectError(response, 403, ErrorCode.FORBIDDEN)
    expect(db.update).not.toHaveBeenCalled()
  })

  it.each([
    ['does not exist', undefined],
    ['is soft-deleted', { ...TARGET_USER, deletedAt: new Date('2026-12-01') }],
  ])('returns 404 when the user %s', async (_case, target) => {
    mockUsers(ADMIN_USER, target)

    const response = await patchAs(ADMIN_USER, buildPath(TARGET_USER.id), body)

    await expectError(response, 404, ErrorCode.NOT_FOUND)
    expect(db.update).not.toHaveBeenCalled()
  })

  it('returns 422 when the id is not a UUID', async () => {
    mockUsers(ADMIN_USER)

    const response = await patchAs(ADMIN_USER, buildPath('not-a-uuid'), body)

    expect(response.status).toBe(422)
  })
})
