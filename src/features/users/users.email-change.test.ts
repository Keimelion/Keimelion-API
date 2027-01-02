import type { SQL } from 'drizzle-orm'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ErrorCode } from '@keimelion/sdk/enums'
import {
  apiErrorBodySchema,
  usersConfirmEmailChangeResponseSchema,
  usersRequestEmailChangeResponseSchema,
} from '@keimelion/sdk/schemas'
import { env } from '../../config/env.js'
import { db } from '../../db/client.js'
import { accessTokens } from '../../db/entities/access-tokens/access-tokens.schema.js'
import { emailChangeRequests } from '../../db/entities/email-change-requests/email-change-requests.schema.js'
import { extensionCodes } from '../../db/entities/extension-codes/extension-codes.schema.js'
import { refreshTokens } from '../../db/entities/refresh-tokens/refresh-tokens.schema.js'
import { userTokens } from '../../db/entities/user-tokens/user-tokens.schema.js'
import type { User } from '../../db/entities/users/users.schema.js'
import { NodeEnvs } from '../../shared/enums/node-env.js'
import { sendMail } from '../../shared/mail/mail.sender.js'
import type { SendMailInput } from '../../shared/mail/mail.sender.js'
import { apiRequest } from '../../shared/test/api-request.js'
import { generateTestToken, makeAccessTokenEntry } from '../../shared/test/auth.js'
import { renderSql } from '../../shared/test/render-sql.js'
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
  userId: string
  newEmail: string
  tokenHash: string
  expiresAt: Date
}

interface ConfirmTxRows {
  requests: { userId: string; newEmail: string }[]
  updatedRows: { id: string }[]
}

function buildUniqueViolation(constraint: string): Error {
  return Object.assign(new Error('duplicate key'), { code: '23505', constraint_name: constraint })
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

  function mockInsert() {
    const onConflictSpy = vi.fn((_config: { target: unknown; set: object }) => Promise.resolve())
    const valuesSpy = vi.fn((_values: StoredEmailChange) => ({ onConflictDoUpdate: onConflictSpy }))
    vi.mocked(db.insert).mockReturnValue({ values: valuesSpy } as never)
    return { valuesSpy, onConflictSpy }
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

  it('stores one request per account for one hour and leaves the account alone', async () => {
    const { valuesSpy, onConflictSpy } = mockInsert()
    const before = Date.now()

    const response = await postRequest(
      {},
      { newEmail: ' New@Example.com ', currentPassword: PASSWORD },
    )

    const body = (await response.json()) as { emailChangeToken: string }
    usersRequestEmailChangeResponseSchema.parse(body)
    expect(response.status).toBe(200)
    expect(db.insert).toHaveBeenCalledExactlyOnceWith(emailChangeRequests)
    expect(db.update).not.toHaveBeenCalled()
    const stored = valuesSpy.mock.calls[0]?.[0]
    if (stored === undefined) throw new Error('Nothing was stored')
    const { userId, ...replacedFields } = stored
    expect(userId).toBe(USER.id)
    expect(stored.newEmail).toBe(NEW_EMAIL)
    expect(stored.tokenHash).toBe(hashSha256Hex(body.emailChangeToken))
    expect(onConflictSpy).toHaveBeenCalledWith({
      target: emailChangeRequests.userId,
      set: replacedFields,
    })
    const lifetimeMs = stored.expiresAt.getTime() - before
    expect(lifetimeMs).toBeGreaterThanOrEqual(ONE_HOUR_MS)
    expect(lifetimeMs).toBeLessThan(ONE_HOUR_MS + ONE_MINUTE_MS)
  })

  it('emails the link to the new address and a warning to the current one, without the new address', async () => {
    mockInsert()

    const response = await postRequest()

    const { emailChangeToken } = (await response.json()) as { emailChangeToken: string }
    const mails = await readSentMails()
    const confirmation = mails.find((mail) => mail.to === NEW_EMAIL)
    const warning = mails.find((mail) => mail.to === CURRENT_EMAIL)
    expect(confirmation?.subject).toBe('Confirmez votre nouvelle adresse e-mail')
    expect(confirmation?.text).toContain('Bonjour adminuser,')
    expect(confirmation?.text).toContain(
      `${env.WEB_APP_URL}/auth/confirm-email-change#token=${emailChangeToken}`,
    )
    expect(warning?.subject).toBe("Un changement d'adresse e-mail a été demandé")
    expect(warning?.text).toContain('Bonjour adminuser,')
    expect(warning?.text).toContain(`${env.WEB_APP_URL}/auth/forgot-password`)
    expect(`${warning?.html ?? ''}${warning?.text ?? ''}`).not.toContain(NEW_EMAIL)
    expect(`${warning?.html ?? ''}${warning?.text ?? ''}`).not.toContain(emailChangeToken)
  })

  it('never returns the token in production', async () => {
    const originalEnv = env.NODE_ENV
    env.NODE_ENV = NodeEnvs.PRODUCTION
    try {
      mockInsert()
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

  it('refuses an address another account uses', async () => {
    const response = await postRequest({}, undefined, makeAdminUser({ email: NEW_EMAIL }))

    await expectError(response, 409, ErrorCode.CONFLICT)
    const lookup = vi.mocked(db.query.users.findFirst).mock.lastCall?.[0] as { where: SQL }
    expect(renderSql(lookup.where).sql).toBe('("users"."id" <> $1 and lower("users"."email") = $2)')
  })

  it('refuses an address another account is confirming, ignoring expired requests', async () => {
    vi.mocked(db.query.emailChangeRequests.findFirst).mockResolvedValueOnce({
      userId: 'another-user',
      newEmail: NEW_EMAIL,
      tokenHash: hashSha256Hex(RAW_TOKEN),
      expiresAt: new Date(Date.now() + ONE_HOUR_MS),
      createdAt: new Date(),
      updatedAt: new Date(),
    })
    const response = await postRequest()

    await expectError(response, 409, ErrorCode.CONFLICT)
    const lookup = vi.mocked(db.query.emailChangeRequests.findFirst).mock.lastCall?.[0] as {
      where: SQL
    }
    expect(renderSql(lookup.where).sql).toBe(
      '("email_change_requests"."new_email" = $1 and "email_change_requests"."user_id" <> $2 and "email_change_requests"."expires_at" > $3)',
    )
  })

  it('answers 409 when the address is claimed between the check and the write', async () => {
    vi.mocked(db.transaction).mockRejectedValueOnce(
      buildUniqueViolation('email_change_requests_new_email_unique'),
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

  function mockConfirmTx({ requests, updatedRows }: ConfirmTxRows) {
    const consumeSpy = vi.fn((_where: SQL) => ({ returning: () => Promise.resolve(requests) }))
    const whereSpy = vi.fn((_where: SQL) => ({ returning: () => Promise.resolve(updatedRows) }))
    const setSpy = vi.fn((_fields: Record<string, unknown>) => ({ where: whereSpy }))
    const deleteSpy = vi.fn((_table: unknown) => ({ where: consumeSpy }))
    const tx = { update: () => ({ set: setSpy }), delete: deleteSpy }
    vi.mocked(db.transaction).mockImplementationOnce((callback) => callback(tx as never))
    return { consumeSpy, whereSpy, setSpy, deleteSpy }
  }

  async function expectInvalidLink(response: Response): Promise<void> {
    expect(response.status).toBe(400)
    expect(apiErrorBodySchema.parse(await response.json()).code).toBe(
      ErrorCode.INVALID_EMAIL_CHANGE_TOKEN,
    )
  }

  it('uses the request up, replaces and verifies the email, clears the other links and signs out everywhere, in one transaction', async () => {
    const { consumeSpy, whereSpy, setSpy, deleteSpy } = mockConfirmTx({
      requests: [{ userId: USER.id, newEmail: NEW_EMAIL }],
      updatedRows: [{ id: USER.id }],
    })

    const response = await postConfirm()

    usersConfirmEmailChangeResponseSchema.parse(await response.json())
    expect(response.status).toBe(200)
    const consumed = renderSql(consumeSpy.mock.calls[0]?.[0])
    expect(consumed.sql).toBe(
      '("email_change_requests"."token_hash" = $1 and "email_change_requests"."expires_at" > $2)',
    )
    expect(consumed.params[0]).toBe(hashSha256Hex(RAW_TOKEN))
    const fields = setSpy.mock.calls[0]?.[0]
    expect(fields?.emailVerifiedAt).toBeInstanceOf(Date)
    expect(fields).toMatchObject({
      email: NEW_EMAIL,
    })
    expect(renderSql(whereSpy.mock.calls[0]?.[0]).sql).toBe(
      '("users"."id" = $1 and "users"."deleted_at" is null and "users"."banned_at" is null)',
    )
    const deletedLinks = renderSql(consumeSpy.mock.calls[1]?.[0])
    expect(deletedLinks.sql).toBe('"user_tokens"."user_id" = $1')
    expect(deletedLinks.params).toEqual([USER.id])
    expect(deleteSpy.mock.calls.map(([table]) => table)).toEqual([
      emailChangeRequests,
      userTokens,
      accessTokens,
      refreshTokens,
      extensionCodes,
    ])
  })

  it('answers the same error for an unknown, used or expired token and changes nothing', async () => {
    const { setSpy, deleteSpy } = mockConfirmTx({ requests: [], updatedRows: [] })

    await expectInvalidLink(await postConfirm())

    expect(setSpy).not.toHaveBeenCalled()
    expect(deleteSpy).toHaveBeenCalledOnce()
  })

  it('refuses the link of an account banned or deleted since the request', async () => {
    const { deleteSpy } = mockConfirmTx({
      requests: [{ userId: USER.id, newEmail: NEW_EMAIL }],
      updatedRows: [],
    })

    await expectInvalidLink(await postConfirm())

    expect(deleteSpy).toHaveBeenCalledOnce()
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
