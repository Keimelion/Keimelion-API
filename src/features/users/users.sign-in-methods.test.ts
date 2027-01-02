import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { SQL } from 'drizzle-orm'
import { hash } from 'bcryptjs'
import { ErrorCode } from '@keimelion/sdk/enums'
import { usersSignInMethodsResponseSchema } from '@keimelion/sdk/schemas'
import { db } from '../../db/client.js'
import { externalAccounts } from '../../db/entities/external-accounts/external-accounts.schema.js'
import { userTokens } from '../../db/entities/user-tokens/user-tokens.schema.js'
import type { User } from '../../db/entities/users/users.schema.js'
import { sendMail } from '../../shared/mail/mail.sender.js'
import { apiRequest } from '../../shared/test/api-request.js'
import { makeAdminUser } from '../../shared/test/fixtures/users.js'
import { renderSql } from '../../shared/test/render-sql.js'
import { fetchExternalIdentity } from '../auth/external/external-identity.js'
import type { ExternalIdentity } from '../auth/external/external.types.js'
import { signJwt } from '../auth/jwt.service.js'

vi.mock('../../shared/mail/mail.sender.js', () => ({ sendMail: vi.fn() }))
vi.mock('../auth/external/external-identity.js', () => ({ fetchExternalIdentity: vi.fn() }))

const PASSWORD = 'OldPassword1'
const LINK_PATH = '/v1/users/me/linked-providers/google'
const UNLINK_PATH = `${LINK_PATH}/unlink`
const SET_PASSWORD_PATH = '/v1/users/me/set-password'
const GRANT = { code: '4/0Ab_code', codeVerifier: 'v'.repeat(43) }
const USER = makeAdminUser({ role: 'user', email: 'zoe@example.com' })
const IDENTITY: ExternalIdentity = {
  provider: 'google',
  providerAccountId: 'google-id',
  email: null,
  isEmailVerified: false,
  isEmailAuthoritative: false,
  firstName: null,
  pictureUrl: null,
}

async function post(path: string, body: unknown): Promise<Response> {
  const { token } = await signJwt(USER.id, USER.role)
  return apiRequest(path, {
    method: 'POST',
    token,
    body,
    headers: { 'Accept-Language': 'en' },
  })
}

function mockUser(overrides: Partial<User> = {}): void {
  const user = { ...USER, ...overrides, avatarImage: null }
  vi.mocked(db.query.users.findFirst).mockResolvedValue(user)
}

function mockInsertedLinks(rows: { userId: string }[]): void {
  const returning = vi.fn().mockResolvedValue(rows)
  vi.mocked(db.insert).mockReturnValueOnce({
    values: vi.fn().mockReturnValue({
      onConflictDoNothing: vi.fn().mockReturnValue({ returning }),
    }),
  } as never)
}

function mockLockedUser(rows: { id: string }[]): ReturnType<typeof vi.fn> {
  const chain = { from: vi.fn(), where: vi.fn(), for: vi.fn().mockResolvedValue(rows) }
  chain.from.mockReturnValue(chain)
  chain.where.mockReturnValue(chain)
  vi.mocked(db.select).mockReturnValueOnce(chain as never)
  return chain.where
}

function mockDeletedLinks(rows: { userId: string }[]): void {
  vi.mocked(db.delete).mockReturnValueOnce({
    where: vi.fn().mockReturnValue({ returning: vi.fn().mockResolvedValue(rows) }),
  } as never)
}

async function expectError(response: Response, status: number, code: ErrorCode): Promise<void> {
  expect(await response.json()).toMatchObject({ code })
  expect(response.status).toBe(status)
}

beforeEach(() => {
  vi.mocked(db.query.accessTokens.findFirst).mockResolvedValue({
    id: 'token',
    revokedAt: null,
  } as never)
  vi.mocked(sendMail).mockResolvedValue({ isSuccess: true, messageId: 'mail-1' })
  mockUser()
})

describe('POST /v1/users/me/set-password', () => {
  it('sets the first password, keeps the session and sends no email', async () => {
    const where = vi.fn().mockReturnValue({
      returning: vi.fn().mockResolvedValue([{ id: USER.id }]),
    })
    const setSpy = vi.fn().mockReturnValue({ where })
    vi.mocked(db.update).mockReturnValueOnce({ set: setSpy } as never)

    const response = await post(SET_PASSWORD_PATH, { newPassword: 'NewPassword9' })

    const body = usersSignInMethodsResponseSchema.parse(await response.json())
    expect(response.status).toBe(200)
    expect(body.user.hasPassword).toBe(true)
    expect(renderSql(where.mock.calls[0]?.[0] as SQL).sql).toBe(
      '("users"."id" = $1 and "users"."password_hash" is null and "users"."deleted_at" is null)',
    )
    expect(vi.mocked(db.delete).mock.calls.map(([table]) => table)).toEqual([userTokens])
    expect(sendMail).not.toHaveBeenCalled()
  })

  it('refuses an account that already has a password', async () => {
    const response = await post(SET_PASSWORD_PATH, { newPassword: 'NewPassword9' })

    await expectError(response, 409, ErrorCode.PASSWORD_ALREADY_SET)
  })

  it('applies the password rules of a signup', async () => {
    const response = await post(SET_PASSWORD_PATH, { newPassword: 'short' })

    await expectError(response, 422, ErrorCode.UNPROCESSABLE_ENTITY)
  })

  it('needs a session', async () => {
    const response = await apiRequest(SET_PASSWORD_PATH, {
      method: 'POST',
      body: { newPassword: 'NewPassword9' },
    })

    expect(response.status).toBe(401)
  })
})

describe('POST /v1/users/me/linked-providers/:provider', () => {
  beforeEach(() => {
    vi.mocked(fetchExternalIdentity).mockResolvedValue(IDENTITY)
  })

  it('links the provider whatever its email, and tells the owner', async () => {
    mockInsertedLinks([{ userId: USER.id }])
    vi.mocked(db.query.externalAccounts.findMany).mockResolvedValueOnce([
      { provider: 'google' },
    ] as never)

    const response = await post(LINK_PATH, GRANT)

    const body = usersSignInMethodsResponseSchema.parse(await response.json())
    expect(body.user).toMatchObject({ hasPassword: true, linkedProviders: ['google'] })
    await vi.waitFor(() => {
      expect(vi.mocked(sendMail).mock.calls[0]?.[0]).toMatchObject({
        to: USER.email,
        subject: 'Google was added to your account',
        text: expect.stringContaining('Hello adminuser,') as string,
      })
    })
  })

  it.each([
    ['opens another account', { ...USER, id: 'other' }, ErrorCode.OAUTH_ACCOUNT_IN_USE],
    ['is not the one already linked', null, ErrorCode.OAUTH_PROVIDER_ALREADY_LINKED],
  ])('refuses a provider account that %s', async (_reason, holder, code) => {
    mockInsertedLinks([])
    vi.mocked(db.query.externalAccounts.findFirst).mockResolvedValueOnce(
      (holder === null ? undefined : { user: holder }) as never,
    )

    const response = await post(LINK_PATH, GRANT)

    await expectError(response, 409, code)
    expect(sendMail).not.toHaveBeenCalled()
  })

  it('accepts a double submission without a second email', async () => {
    mockInsertedLinks([])
    vi.mocked(db.query.externalAccounts.findFirst).mockResolvedValueOnce({ user: USER } as never)

    const response = await post(LINK_PATH, GRANT)

    expect(response.status).toBe(200)
    expect(sendMail).not.toHaveBeenCalled()
  })

  it('reports a provider that does not answer', async () => {
    vi.mocked(fetchExternalIdentity).mockResolvedValue({
      errorCode: ErrorCode.OAUTH_PROVIDER_UNAVAILABLE,
    })

    const response = await post(LINK_PATH, GRANT)

    await expectError(response, 502, ErrorCode.OAUTH_PROVIDER_UNAVAILABLE)
    expect(db.insert).not.toHaveBeenCalled()
  })
})

describe('POST /v1/users/me/linked-providers/:provider/unlink', () => {
  beforeEach(async () => {
    mockUser({ passwordHash: await hash(PASSWORD, 4) })
  })

  it('unlinks the provider with the current password, and tells the owner', async () => {
    const whereSpy = mockLockedUser([{ id: USER.id }])
    mockDeletedLinks([{ userId: USER.id }])

    const response = await post(UNLINK_PATH, { currentPassword: PASSWORD })

    const body = usersSignInMethodsResponseSchema.parse(await response.json())
    expect(body.user.linkedProviders).toEqual([])
    expect(renderSql(whereSpy.mock.calls[0]?.[0] as SQL).sql).toContain('"password_hash" = $2')
    expect(db.delete).toHaveBeenCalledExactlyOnceWith(externalAccounts)
    await vi.waitFor(() => {
      expect(vi.mocked(sendMail).mock.calls[0]?.[0]).toMatchObject({
        to: USER.email,
        subject: 'Google was removed from your account',
        text: expect.stringContaining('Hello adminuser,') as string,
      })
    })
  })

  it('refuses a wrong password', async () => {
    const response = await post(UNLINK_PATH, { currentPassword: 'WrongPassword1' })

    await expectError(response, 400, ErrorCode.INVALID_CREDENTIALS)
    expect(db.delete).not.toHaveBeenCalled()
  })

  it('refuses an account without a password', async () => {
    mockUser({ passwordHash: null })

    const response = await post(UNLINK_PATH, { currentPassword: PASSWORD })

    await expectError(response, 409, ErrorCode.LAST_SIGN_IN_METHOD)
    expect(db.delete).not.toHaveBeenCalled()
  })

  it('unlinks nothing when the password is removed in the meantime', async () => {
    mockLockedUser([])

    const response = await post(UNLINK_PATH, { currentPassword: PASSWORD })

    await expectError(response, 400, ErrorCode.INVALID_CREDENTIALS)
    expect(db.delete).not.toHaveBeenCalled()
  })

  it('answers 404 for a provider that is not linked', async () => {
    mockLockedUser([{ id: USER.id }])
    mockDeletedLinks([])

    const response = await post(UNLINK_PATH, { currentPassword: PASSWORD })

    await expectError(response, 404, ErrorCode.NOT_FOUND)
    expect(sendMail).not.toHaveBeenCalled()
  })
})
