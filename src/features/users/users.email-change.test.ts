import type { SQL } from 'drizzle-orm'
import { PgDialect } from 'drizzle-orm/pg-core'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ErrorCode } from '@keimelion/sdk/enums'
import {
  apiErrorBodySchema,
  usersConfirmEmailChangeResponseSchema,
  usersGetProfileResponseSchema,
  usersRequestEmailChangeResponseSchema,
} from '@keimelion/sdk/schemas'
import { env } from '../../config/env.js'
import { db } from '../../db/client.js'
import { accessTokens } from '../../db/entities/access-tokens/access-tokens.schema.js'
import { extensionCodes } from '../../db/entities/extension-codes/extension-codes.schema.js'
import { refreshTokens } from '../../db/entities/refresh-tokens/refresh-tokens.schema.js'
import type { User } from '../../db/entities/users/users.schema.js'
import { NodeEnvs } from '../../shared/enums/node-env.js'
import { sendMail } from '../../shared/mail/mail.sender.js'
import type { SendMailInput } from '../../shared/mail/mail.sender.js'
import { apiRequest } from '../../shared/test/api-request.js'
import { generateTestToken, makeAccessTokenEntry } from '../../shared/test/auth.js'
import { makeAdminUser } from '../../shared/test/fixtures/users.js'
import { hashPassword, hashSha256Hex } from '../../shared/utils/hash.js'
import { ONE_HOUR_MS, ONE_MINUTE_MS } from '../../shared/utils/time.js'

vi.mock('../../shared/mail/mail.sender.js', () => ({ sendMail: vi.fn() }))

const PASSWORD = 'CurrentPassword1'
const CURRENT_EMAIL = 'user@example.com'
const NEW_EMAIL = 'new@example.com'
const RAW_TOKEN = 'ab'.repeat(32)
const REQUEST_PATH = '/v1/users/me/request-email-change'
const CONFIRM_PATH = '/v1/users/me/confirm-email-change'
const USER = makeAdminUser({ email: CURRENT_EMAIL, role: 'user' })

interface StoredEmailChange {
  pendingEmail: string
  emailChangeTokenHash: string
  emailChangeTokenExpiresAt: Date
}

function buildUniqueViolation(constraint: string): Error {
  return Object.assign(new Error('duplicate key'), { code: '23505', constraint_name: constraint })
}

function renderSql(expression: unknown): ReturnType<PgDialect['sqlToQuery']> {
  return new PgDialect().sqlToQuery(expression as SQL)
}

describe('POST /v1/users/me/request-email-change', () => {
  beforeEach(() => {
    vi.mocked(db.query.accessTokens.findFirst).mockResolvedValue(makeAccessTokenEntry(USER.id))
    vi.mocked(sendMail).mockResolvedValue({ isSuccess: true, messageId: 'mail-1' })
  })

  async function postRequest(
    overrides: Partial<User> = {},
    body: unknown = { newEmail: NEW_EMAIL, currentPassword: PASSWORD },
    holder?: User,
  ): Promise<Response> {
    const user = { ...USER, passwordHash: await hashPassword(PASSWORD), ...overrides }
    vi.mocked(db.query.users.findFirst)
      .mockResolvedValueOnce(user)
      .mockResolvedValueOnce(user)
      .mockResolvedValueOnce(holder)
    return apiRequest(REQUEST_PATH, {
      method: 'POST',
      token: await generateTestToken(USER.id),
      headers: { 'Accept-Language': 'fr' },
      body,
    })
  }

  function mockUpdate(): ReturnType<typeof vi.fn> {
    const setSpy = vi.fn(() => ({ where: vi.fn(() => Promise.resolve()) }))
    vi.mocked(db.update).mockReturnValue({ set: setSpy } as never)
    return setSpy
  }

  async function readSentMails(): Promise<SendMailInput[]> {
    await vi.waitFor(() => {
      expect(sendMail).toHaveBeenCalledTimes(2)
    })
    return vi.mocked(sendMail).mock.calls.map(([mail]) => mail)
  }

  async function expectError(response: Response, status: number, code: ErrorCode): Promise<void> {
    expect(response.status).toBe(status)
    expect(apiErrorBodySchema.parse(await response.json()).code).toBe(code)
    expect(sendMail).not.toHaveBeenCalled()
  }

  it('stores the pending address with the token hash for one hour and leaves the current email alone', async () => {
    const setSpy = mockUpdate()
    const before = Date.now()

    const response = await postRequest(
      {},
      { newEmail: ' New@Example.com ', currentPassword: PASSWORD },
    )

    const body = (await response.json()) as { emailChangeToken: string }
    usersRequestEmailChangeResponseSchema.parse(body)
    const stored = setSpy.mock.lastCall?.[0] as StoredEmailChange
    expect(response.status).toBe(200)
    expect(Object.keys(stored).sort()).toEqual([
      'emailChangeTokenExpiresAt',
      'emailChangeTokenHash',
      'pendingEmail',
    ])
    expect(stored.pendingEmail).toBe(NEW_EMAIL)
    expect(stored.emailChangeTokenHash).toBe(hashSha256Hex(body.emailChangeToken))
    const lifetimeMs = stored.emailChangeTokenExpiresAt.getTime() - before
    expect(lifetimeMs).toBeGreaterThanOrEqual(ONE_HOUR_MS)
    expect(lifetimeMs).toBeLessThan(ONE_HOUR_MS + ONE_MINUTE_MS)
  })

  it('emails the link to the new address and a warning to the current one, without the new address', async () => {
    mockUpdate()

    const response = await postRequest()

    const { emailChangeToken } = (await response.json()) as { emailChangeToken: string }
    const mails = await readSentMails()
    const confirmation = mails.find((mail) => mail.to === NEW_EMAIL)
    const warning = mails.find((mail) => mail.to === CURRENT_EMAIL)
    expect(confirmation?.subject).toBe('Confirmez votre nouvelle adresse e-mail')
    expect(confirmation?.text).toContain(
      `${env.WEB_APP_URL}/auth/confirm-email-change#token=${emailChangeToken}`,
    )
    expect(warning?.subject).toBe("Un changement d'adresse e-mail a été demandé")
    expect(warning?.text).toContain(`${env.WEB_APP_URL}/auth/forgot-password`)
    expect(`${warning?.html ?? ''}${warning?.text ?? ''}`).not.toContain(NEW_EMAIL)
    expect(`${warning?.html ?? ''}${warning?.text ?? ''}`).not.toContain(emailChangeToken)
  })

  it('never returns the token in production', async () => {
    const originalEnv = env.NODE_ENV
    env.NODE_ENV = NodeEnvs.PRODUCTION
    try {
      mockUpdate()
      const response = await postRequest()
      expect(await response.json()).toEqual({
        message: 'A confirmation link has been sent to the new address',
      })
    } finally {
      env.NODE_ENV = originalEnv
    }
  })

  it('refuses a wrong password', async () => {
    const response = await postRequest(
      {},
      { newEmail: NEW_EMAIL, currentPassword: 'WrongPassword1' },
    )
    await expectError(response, 400, ErrorCode.INVALID_CREDENTIALS)
    expect(db.transaction).not.toHaveBeenCalled()
  })

  it('refuses an account without a password', async () => {
    const response = await postRequest({ passwordHash: null })
    await expectError(response, 400, ErrorCode.INVALID_OPERATION)
  })

  it('refuses while the current email is not verified', async () => {
    const response = await postRequest({ emailVerifiedAt: null, createdAt: new Date() })
    await expectError(response, 403, ErrorCode.EMAIL_NOT_VERIFIED)
  })

  it('refuses the current address, whatever its case', async () => {
    const response = await postRequest(
      { email: 'User@Example.com' },
      {
        newEmail: CURRENT_EMAIL,
        currentPassword: PASSWORD,
      },
    )
    await expectError(response, 409, ErrorCode.CONFLICT)
  })

  it('refuses an address another account uses or is confirming, ignoring expired requests', async () => {
    const response = await postRequest({}, undefined, makeAdminUser({ email: NEW_EMAIL }))

    await expectError(response, 409, ErrorCode.CONFLICT)
    const lookup = vi.mocked(db.query.users.findFirst).mock.lastCall?.[0] as { where: SQL }
    expect(renderSql(lookup.where).sql).toBe(
      '("users"."id" <> $1 and (lower("users"."email") = $2 or (lower("users"."pending_email") = $3 and "users"."email_change_token_expires_at" > $4)))',
    )
  })

  it('answers 409 when the address is claimed between the check and the write', async () => {
    vi.mocked(db.transaction).mockRejectedValueOnce(
      buildUniqueViolation('users_pending_email_lower_unique'),
    )
    const response = await postRequest()
    await expectError(response, 409, ErrorCode.CONFLICT)
  })

  it.each([
    { currentPassword: PASSWORD },
    { newEmail: NEW_EMAIL },
    { newEmail: 'not-an-email', currentPassword: PASSWORD },
  ])('answers 422 for the malformed body %j', async (body) => {
    const response = await postRequest({}, body)
    expect(response.status).toBe(422)
  })

  it('answers 401 when signed out', async () => {
    const response = await apiRequest(REQUEST_PATH, {
      method: 'POST',
      body: { newEmail: NEW_EMAIL, currentPassword: PASSWORD },
    })
    expect(response.status).toBe(401)
  })
})

describe('POST /v1/users/me/confirm-email-change', () => {
  function postConfirm(token: unknown = RAW_TOKEN): Promise<Response> {
    return apiRequest(CONFIRM_PATH, { method: 'POST', body: { token } })
  }

  function mockConfirmTx(updatedRows: { id: string }[]) {
    const whereSpy = vi.fn((_where: SQL) => ({ returning: () => Promise.resolve(updatedRows) }))
    const setSpy = vi.fn((_fields: Record<string, unknown>) => ({ where: whereSpy }))
    const deleteSpy = vi.fn((_table: unknown) => ({ where: () => Promise.resolve() }))
    const tx = { update: () => ({ set: setSpy }), delete: deleteSpy }
    vi.mocked(db.transaction).mockImplementationOnce((callback) => callback(tx as never))
    return { whereSpy, setSpy, deleteSpy }
  }

  it('replaces and verifies the email, clears every pending link and signs out everywhere, in one transaction', async () => {
    const { whereSpy, setSpy, deleteSpy } = mockConfirmTx([{ id: USER.id }])

    const response = await postConfirm()

    usersConfirmEmailChangeResponseSchema.parse(await response.json())
    const fields = setSpy.mock.calls[0]?.[0]
    expect(response.status).toBe(200)
    expect(renderSql(fields?.email).sql).toBe('"users"."pending_email"')
    expect(fields?.emailVerifiedAt).toBeInstanceOf(Date)
    expect(fields).toMatchObject({
      pendingEmail: null,
      emailChangeTokenHash: null,
      emailChangeTokenExpiresAt: null,
      passwordResetTokenHash: null,
      passwordResetTokenExpiresAt: null,
      emailVerifyTokenHash: null,
    })
    const where = renderSql(whereSpy.mock.calls[0]?.[0])
    expect(where.sql).toBe(
      '("users"."email_change_token_hash" = $1 and "users"."email_change_token_expires_at" > $2 and "users"."deleted_at" is null and "users"."banned_at" is null)',
    )
    expect(where.params[0]).toBe(hashSha256Hex(RAW_TOKEN))
    expect(deleteSpy.mock.calls.map(([table]) => table)).toEqual([
      accessTokens,
      refreshTokens,
      extensionCodes,
    ])
  })

  it('answers the same error for an unknown, used or expired token and signs nobody out', async () => {
    const { deleteSpy } = mockConfirmTx([])

    const response = await postConfirm()

    expect(response.status).toBe(400)
    expect(apiErrorBodySchema.parse(await response.json()).code).toBe(
      ErrorCode.INVALID_EMAIL_CHANGE_TOKEN,
    )
    expect(deleteSpy).not.toHaveBeenCalled()
  })

  it('answers 409 when another account took the address since the request', async () => {
    vi.mocked(db.transaction).mockRejectedValueOnce(
      buildUniqueViolation('users_email_lower_unique'),
    )

    const response = await postConfirm()

    expect(response.status).toBe(409)
    expect(apiErrorBodySchema.parse(await response.json()).code).toBe(ErrorCode.CONFLICT)
  })

  it.each(['short', 'Z'.repeat(64), null])(
    'answers 422 for the malformed token %j',
    async (token) => {
      const response = await postConfirm(token)
      expect(response.status).toBe(422)
    },
  )
})

describe('pending email change privacy', () => {
  it('never exposes the pending address, the token hash or its expiry in the profile', async () => {
    const user = {
      ...USER,
      pendingEmail: NEW_EMAIL,
      emailChangeTokenHash: hashSha256Hex(RAW_TOKEN),
      emailChangeTokenExpiresAt: new Date(Date.now() + ONE_HOUR_MS),
      avatarImage: null,
    }
    vi.mocked(db.query.accessTokens.findFirst).mockResolvedValue(makeAccessTokenEntry(USER.id))
    vi.mocked(db.query.users.findFirst).mockResolvedValue(user)

    const response = await apiRequest('/v1/users/me', { token: await generateTestToken(USER.id) })

    const text = await response.text()
    usersGetProfileResponseSchema.parse(JSON.parse(text))
    expect(text).not.toContain(NEW_EMAIL)
    expect(text).not.toMatch(/pendingEmail|emailChange/)
  })
})
