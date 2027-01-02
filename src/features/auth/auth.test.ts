import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import type { SQL } from 'drizzle-orm'
import { decodeJwt } from 'jose'
import { PgDialect } from 'drizzle-orm/pg-core'
import { db } from '../../db/client.js'
import { env } from '../../config/env.js'
import { ErrorCode } from '@keimelion/sdk/enums'
import {
  EMAIL_MAX_LENGTH,
  EXTENSION_CODE_TTL_SECONDS,
  extensionCodeCreateResponseSchema,
  extensionCodeExchangeResponseSchema,
  RESEND_VERIFICATION_COOLDOWN_SECONDS,
  apiErrorBodySchema,
  forgotPasswordResponseSchema,
  loginResponseSchema,
  logoutResponseSchema,
  refreshResponseSchema,
  registerResponseSchema,
  resendVerificationResponseSchema,
  resetPasswordResponseSchema,
  validationErrorMetadataSchema,
  verifyEmailResponseSchema,
  USERNAME_TAKEN_MESSAGE,
} from '@keimelion/sdk/schemas'
import { NodeEnvs } from '../../shared/enums/node-env.js'
import { sendMail } from '../../shared/mail/mail.sender.js'
import { apiMultipartRequest, apiRequest } from '../../shared/test/api-request.js'
import { generateTestToken, makeAccessTokenEntry } from '../../shared/test/auth.js'
import { hashSha256Hex } from '../../shared/utils/hash.js'
import { logger } from '../../shared/utils/logger.js'
import { ONE_DAY_MS, ONE_HOUR_MS, ONE_MINUTE_MS, ONE_SECOND_MS } from '../../shared/utils/time.js'
import { accessTokens } from '../../db/entities/access-tokens/access-tokens.schema.js'
import { extensionCodes } from '../../db/entities/extension-codes/extension-codes.schema.js'
import { emailChangeRequests } from '../../db/entities/email-change-requests/email-change-requests.schema.js'
import { refreshTokens } from '../../db/entities/refresh-tokens/refresh-tokens.schema.js'
import type { User } from '../../db/entities/users/users.schema.js'
import { userTokens } from '../../db/entities/user-tokens/user-tokens.schema.js'
import { renderSql } from '../../shared/test/render-sql.js'
import {
  mockMailRecipientLock,
  mockUserLock,
  mockUserTokenLookup,
  mockUserTokenSave,
} from '../../shared/test/user-tokens.js'
import type { UserTokenRowWithUser } from '../../shared/types/user-token.js'

vi.mock('../../shared/mail/mail.sender.js', () => ({ sendMail: vi.fn() }))

const TEST_REFRESH_TOKEN_HASH = 'a'.repeat(64)

const VALID_USER = {
  id: '00000000-0000-0000-0000-000000000001',
  email: 'user@example.com',
  username: 'testuser',
  passwordHash: '$2a$04$somevalidhashvalue.thatislong.enoughfortest',
  authProvider: 'email' as const,
  role: 'user' as const,
  avatarImageId: null,
  cgvAcceptedAt: new Date('2024-01-01'),
  isMarketingOptedIn: false,
  isGiftReservedEmailOptedIn: false,
  locale: 'fr' as const,
  defaultCurrencyCode: 'EUR',
  emailVerifiedAt: new Date('2024-01-02'),
  lastActiveAt: null,
  activatedAt: new Date('2024-01-01'),
  userStatus: 'active' as const,
  deletedAt: null,
  bannedAt: null,
  banReason: null,
  createdAt: new Date('2024-01-01'),
  updatedAt: new Date('2024-01-01'),
}

const ACCESS_TOKEN_ENTRY = makeAccessTokenEntry(VALID_USER.id)

const VALID_REFRESH_TOKEN_ROW = {
  id: '00000000-0000-0000-0000-000000000010',
  userId: VALID_USER.id,
  tokenHash: TEST_REFRESH_TOKEN_HASH,
  expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
  createdAt: new Date('2024-01-01'),
  updatedAt: new Date('2024-01-01'),
  revokedAt: null,
}

const WEB_APP_URL = 'https://app.keimelion.test'
const BACKOFFICE_URL = 'https://backoffice.keimelion.test'
const LOGIN_PASSWORD = 'securepassword123'
const MAIL_SENT = { isSuccess: true, messageId: 'message-1' } as const
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

interface SentMail {
  to: string
  subject: string
  html: string
  text: string
}

async function waitForSentMail(): Promise<SentMail> {
  await vi.waitFor(() => {
    expect(sendMail).toHaveBeenCalledOnce()
  })
  return vi.mocked(sendMail).mock.calls[0]?.[0] as SentMail
}

async function flushBackgroundWork(): Promise<void> {
  await new Promise((resolve) => setImmediate(resolve))
}

function spyOnAllLogLevels(): () => string {
  const spies = (['debug', 'info', 'warn', 'error'] as const).map((level) =>
    vi.spyOn(logger, level).mockImplementation(() => undefined),
  )
  return () => JSON.stringify(spies.map((spy) => spy.mock.calls))
}

function postForgotPassword(
  email: string,
  headers: Record<string, string> = {},
): Promise<Response> {
  return apiRequest('/v1/auth/forgot-password', { method: 'POST', body: { email }, headers })
}

function mockInsertReturning(returnValue: unknown): void {
  vi.mocked(db.insert).mockReturnValueOnce({
    values: vi.fn().mockReturnValueOnce({
      returning: vi.fn().mockResolvedValueOnce([returnValue]),
    }),
  } as never)
}

function mockInsertNoReturning(): void {
  vi.mocked(db.insert).mockReturnValueOnce({
    values: vi.fn().mockResolvedValueOnce(undefined),
  } as never)
}

function readEmailedVerifyToken(mail: SentMail): string {
  return /verify-email#token=([0-9a-f-]+)/.exec(mail.text)?.[1] ?? ''
}

function expectExpiresIn(ttlMs: number, expiresAt: Date | undefined, before: number): void {
  const remainingMs = (expiresAt?.getTime() ?? 0) - before
  expect(remainingMs).toBeGreaterThanOrEqual(ttlMs)
  expect(remainingMs).toBeLessThan(ttlMs + ONE_MINUTE_MS)
}

function expectExpiresInVerifyTtl(expiresAt: Date | undefined, before: number): void {
  expectExpiresIn(env.EMAIL_VERIFY_TOKEN_TTL_HOURS * ONE_HOUR_MS, expiresAt, before)
}

function computeGracePeriodMs(): number {
  return env.EMAIL_VERIFICATION_GRACE_DAYS * ONE_DAY_MS
}

function buildUnverifiedFields(createdAt: Date): Partial<User> {
  return { emailVerifiedAt: null, userStatus: 'unverified', createdAt }
}

async function postLoginAs(overrides: Partial<User>): Promise<Response> {
  const bcrypt = await import('bcryptjs')
  const passwordHash = await bcrypt.default.hash(LOGIN_PASSWORD, 4)
  vi.mocked(db.query.users.findFirst).mockResolvedValueOnce({
    ...VALID_USER,
    ...overrides,
    passwordHash,
  })
  return apiRequest('/v1/auth/login', {
    method: 'POST',
    body: { email: VALID_USER.email, password: LOGIN_PASSWORD },
  })
}

function postRefreshAs(overrides: Partial<User>): Promise<Response> {
  vi.mocked(db.query.refreshTokens.findFirst).mockResolvedValueOnce(VALID_REFRESH_TOKEN_ROW)
  vi.mocked(db.query.users.findFirst).mockResolvedValueOnce({ ...VALID_USER, ...overrides })
  return apiRequest('/v1/auth/refresh', { method: 'POST', body: { refreshToken: 'some-token' } })
}

function renderTokenLookup(): ReturnType<PgDialect['sqlToQuery']> {
  const { where } = vi.mocked(db.query.userTokens.findFirst).mock.calls[0]?.[0] as { where: SQL }
  return new PgDialect().sqlToQuery(where)
}

describe('POST /v1/auth/register', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(sendMail).mockResolvedValue(MAIL_SENT)
  })

  function mockRegistrationInserts() {
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(undefined)
    const userValuesSpy = vi.fn().mockReturnValueOnce({
      returning: vi.fn().mockResolvedValueOnce([VALID_USER]),
    })
    vi.mocked(db.insert).mockReturnValueOnce({ values: userValuesSpy } as never)
    const { valuesSpy: tokenValuesSpy } = mockUserTokenSave()
    mockInsertNoReturning()
    return { userValuesSpy, tokenValuesSpy }
  }

  function postRegister(headers: Record<string, string> = {}): Promise<Response> {
    return apiRequest('/v1/auth/register', {
      method: 'POST',
      body: { email: 'user@example.com', password: 'securepassword123' },
      headers,
    })
  }

  it('creates the account and its session in one transaction, and sends no email when it rolls back', async () => {
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(undefined)
    vi.mocked(db.transaction).mockRejectedValueOnce(new Error('connection lost'))

    const response = await postRegister()

    expect(response.status).toBe(500)
    expect(db.transaction).toHaveBeenCalledOnce()
    expect(sendMail).not.toHaveBeenCalled()
  })

  it.each([
    ['users_username_unique', 'USERNAME_TAKEN', USERNAME_TAKEN_MESSAGE],
    ['users_email_lower_unique', 'CONFLICT', 'Resource already exists'],
  ])(
    'answers 409 and sends no email when the %s constraint refuses the account',
    async (constraintName, code, message) => {
      vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(undefined)
      vi.mocked(db.transaction).mockRejectedValueOnce(
        Object.assign(new Error('duplicate key'), {
          code: '23505',
          constraint_name: constraintName,
        }),
      )

      const response = await postRegister()

      expect(response.status).toBe(409)
      expect(await response.json()).toMatchObject({ code, message })
      expect(sendMail).not.toHaveBeenCalled()
    },
  )

  it('activates the account at registration and stores the unverified status', async () => {
    const { userValuesSpy } = mockRegistrationInserts()

    const response = await postRegister()

    const { activatedAt, userStatus } = userValuesSpy.mock.calls[0]?.[0] as {
      activatedAt: unknown
      userStatus: string
    }
    expect(response.status).toBe(201)
    expect(activatedAt).toBeInstanceOf(Date)
    expect(userStatus).toBe('unverified')
  })

  it('sends a French verification email by default, linking the web app with the stored token', async () => {
    const { tokenValuesSpy } = mockRegistrationInserts()

    const response = await postRegister()

    const mail = await waitForSentMail()
    const emailedToken = readEmailedVerifyToken(mail)
    const verifyUrl = `${WEB_APP_URL}/auth/verify-email#token=${emailedToken}`
    expect(response.status).toBe(201)
    expect(emailedToken).toMatch(UUID_REGEX)
    expect(tokenValuesSpy.mock.calls[0]?.[0].tokenHash).toBe(hashSha256Hex(emailedToken))
    expect(mail.to).toBe('user@example.com')
    expect(mail.text).toContain('Bonjour testuser,')
    expect(mail.subject).toBe('Confirmez votre adresse e-mail')
    expect(mail.html).toContain('<html lang="fr">')
    expect(mail.html).toContain(`href="${verifyUrl}"`)
    expect(mail.html).toContain('banner-account.png')
    expect(mail.text).toContain(`Confirmer mon adresse :\n${verifyUrl}`)
    expect(mail.text).toContain(
      'Ce lien est valable 24 heures. Passé ce délai, il ne fonctionnera plus.',
    )
    expect(mail.text).not.toContain('en demander un nouveau')
  })

  it('stores only the sha256 hash of the emailed token, valid for EMAIL_VERIFY_TOKEN_TTL_HOURS', async () => {
    const { tokenValuesSpy } = mockRegistrationInserts()

    const before = Date.now()
    await postRegister()

    const emailedToken = readEmailedVerifyToken(await waitForSentMail())
    const stored = tokenValuesSpy.mock.calls[0]?.[0]
    expect(vi.mocked(db.insert).mock.calls[1]?.[0]).toBe(userTokens)
    expect(stored).toMatchObject({
      userId: VALID_USER.id,
      type: 'email_verification',
      tokenHash: hashSha256Hex(emailedToken),
    })
    expectExpiresInVerifyTtl(stored?.expiresAt, before)
  })

  it('sends the verification email in the language of the request', async () => {
    mockRegistrationInserts()

    await postRegister({ 'Accept-Language': 'en-GB,en;q=0.9,fr;q=0.8' })

    const mail = await waitForSentMail()
    expect(mail.subject).toBe('Confirm your email address')
    expect(mail.text).toContain('This link is valid for 24 hours.')
  })

  it('falls back to French for a language the emails do not support', async () => {
    mockRegistrationInserts()

    await postRegister({ 'Accept-Language': 'de-DE' })

    expect((await waitForSentMail()).subject).toBe('Confirmez votre adresse e-mail')
  })

  it('stores the language of the request as the account locale, French by default', async () => {
    const { userValuesSpy: englishValuesSpy } = mockRegistrationInserts()
    await postRegister({ 'Accept-Language': 'en-GB,en;q=0.9,fr;q=0.8' })
    const { userValuesSpy: defaultValuesSpy } = mockRegistrationInserts()
    await postRegister({ 'Accept-Language': 'de-DE' })

    expect(englishValuesSpy.mock.calls[0]?.[0]).toMatchObject({ locale: 'en' })
    expect(defaultValuesSpy.mock.calls[0]?.[0]).toMatchObject({ locale: 'fr' })
  })

  it('still returns 201 when the provider fails, logging neither recipient nor link', async () => {
    mockRegistrationInserts()
    vi.mocked(sendMail).mockResolvedValueOnce({ isSuccess: false, reason: 'timeout' })
    const readLogs = spyOnAllLogLevels()

    const response = await postRegister()

    expect(response.status).toBe(201)
    await vi.waitFor(() => {
      expect(logger.warn).toHaveBeenCalledWith({
        event: 'auth_verification_email_failed',
        reason: 'timeout',
      })
    })
    expect(readLogs()).not.toContain('user@example.com')
    expect(readLogs()).not.toContain('verify-email')
  })

  it('does not send any email when the address is already taken', async () => {
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(VALID_USER)

    const response = await postRegister()

    await flushBackgroundWork()
    expect(response.status).toBe(409)
    expect(sendMail).not.toHaveBeenCalled()
  })

  it('returns 201 with user, accessToken and refreshToken when registration is successful', async () => {
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(undefined)
    mockInsertReturning(VALID_USER)
    mockUserTokenSave()
    const accessTokenValuesSpy = vi.fn().mockResolvedValueOnce(undefined)
    vi.mocked(db.insert).mockReturnValueOnce({ values: accessTokenValuesSpy } as never)

    const response = await apiRequest('/v1/auth/register', {
      method: 'POST',
      body: {
        email: 'user@example.com',
        password: 'securepassword123',
        isCgvAccepted: true,
      },
    })

    const body = registerResponseSchema.parse(await response.json())
    const storedAccessToken = accessTokenValuesSpy.mock.calls[0]?.[0] as {
      tokenId: string
      userId: string
    }
    expect(response.status).toBe(201)
    expect(body.user.email).toBe('user@example.com')
    expect(vi.mocked(db.insert).mock.calls[2]?.[0]).toBe(accessTokens)
    expect(storedAccessToken).toMatchObject({
      tokenId: decodeJwt(body.accessToken).jti,
      userId: VALID_USER.id,
    })
    expect(body.refreshToken).toMatch(/^[a-f0-9]{64}$/)
  })

  it('exposes the email verification deadline of the new unverified account', async () => {
    const createdAt = new Date()
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(undefined)
    mockInsertReturning({ ...VALID_USER, ...buildUnverifiedFields(createdAt) })

    const response = await postRegister()

    const body = registerResponseSchema.parse(await response.json())
    expect(response.status).toBe(201)
    expect(body.user.emailVerifiedAt).toBeNull()
    expect(body.user.emailVerificationDeadlineAt).toEqual(
      new Date(createdAt.getTime() + computeGracePeriodMs()),
    )
  })

  it('persists defaultCurrencyCode when defaultCurrency is provided', async () => {
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(undefined)
    const valuesSpy = vi.fn().mockReturnValueOnce({
      returning: vi.fn().mockResolvedValueOnce([{ ...VALID_USER, defaultCurrencyCode: 'EUR' }]),
    })
    vi.mocked(db.insert).mockReturnValueOnce({ values: valuesSpy } as never)
    mockUserTokenSave()
    mockInsertNoReturning()

    const response = await apiRequest('/v1/auth/register', {
      method: 'POST',
      body: {
        email: 'user@example.com',
        password: 'securepassword123',
        defaultCurrency: 'EUR',
      },
    })

    const body = (await response.json()) as { user: { defaultCurrency: string } }
    expect(response.status).toBe(201)
    expect(body.user.defaultCurrency).toBe('EUR')
    const insertedRow = valuesSpy.mock.calls[0]?.[0] as { defaultCurrencyCode?: string }
    expect(insertedRow.defaultCurrencyCode).toBe('EUR')
  })

  it('falls back to the DB default (EUR) when defaultCurrency is omitted', async () => {
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(undefined)
    const valuesSpy = vi.fn().mockReturnValueOnce({
      returning: vi.fn().mockResolvedValueOnce([VALID_USER]),
    })
    vi.mocked(db.insert).mockReturnValueOnce({ values: valuesSpy } as never)
    mockUserTokenSave()
    mockInsertNoReturning()

    const response = await apiRequest('/v1/auth/register', {
      method: 'POST',
      body: {
        email: 'user@example.com',
        password: 'securepassword123',
      },
    })

    expect(response.status).toBe(201)
    const insertedRow = valuesSpy.mock.calls[0]?.[0] as { defaultCurrencyCode?: string }
    expect(insertedRow).not.toHaveProperty('defaultCurrencyCode')
    const body = (await response.json()) as { user: { defaultCurrency: string } }
    expect(body.user.defaultCurrency).toBe('EUR')
  })

  it('returns 422 when defaultCurrency is not a supported ISO code', async () => {
    const response = await apiRequest('/v1/auth/register', {
      method: 'POST',
      body: {
        email: 'user@example.com',
        password: 'securepassword123',
        defaultCurrency: 'XYZ',
      },
    })

    expect(response.status).toBe(422)
  })

  it('returns 409 when email already exists', async () => {
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(VALID_USER)

    const response = await apiRequest('/v1/auth/register', {
      method: 'POST',
      body: {
        email: 'user@example.com',
        password: 'securepassword123',
        isCgvAccepted: true,
      },
    })

    expect(response.status).toBe(409)
  })

  it('returns 422 when username contains invalid characters', async () => {
    const response = await apiRequest('/v1/auth/register', {
      method: 'POST',
      body: {
        email: 'user@example.com',
        password: 'securepassword123',
        isCgvAccepted: true,
        username: 'invalid username with spaces',
      },
    })

    expect(response.status).toBe(422)
  })

  it('returns 422 when password is too short', async () => {
    const response = await apiRequest('/v1/auth/register', {
      method: 'POST',
      body: {
        email: 'user@example.com',
        password: 'short',
        isCgvAccepted: true,
      },
    })

    expect(response.status).toBe(422)
  })

  it('returns 422 without touching the DB when the email is longer than the email columns', async () => {
    const domain = '@example.com'
    const response = await apiRequest('/v1/auth/register', {
      method: 'POST',
      body: {
        email: `${'a'.repeat(EMAIL_MAX_LENGTH + 1 - domain.length)}${domain}`,
        password: 'securepassword123',
        isCgvAccepted: true,
      },
    })

    expect(response.status).toBe(422)
    expect(db.insert).not.toHaveBeenCalled()
  })
})

describe('POST /v1/auth/verify-email', () => {
  const VERIFY_TOKEN = '00000000-0000-4000-8000-000000000099'
  const UNVERIFIED_USER = {
    ...VALID_USER,
    emailVerifiedAt: null,
    userStatus: 'unverified' as const,
  }

  beforeEach(() => {
    vi.clearAllMocks()
  })

  function buildVerifyTokenOf(user: User): UserTokenRowWithUser {
    return {
      userId: user.id,
      type: 'email_verification',
      tokenHash: hashSha256Hex(VERIFY_TOKEN),
      expiresAt: new Date(Date.now() + ONE_HOUR_MS),
      createdAt: new Date('2024-01-01'),
      updatedAt: new Date('2024-01-01'),
      user,
    }
  }

  function mockEmailVerification(verifiedRows: unknown[]): {
    setSpy: ReturnType<typeof vi.fn>
    whereSpy: ReturnType<typeof vi.fn>
  } {
    const whereSpy = vi
      .fn()
      .mockReturnValueOnce({ returning: vi.fn().mockResolvedValueOnce(verifiedRows) })
    const setSpy = vi.fn().mockReturnValueOnce({ where: whereSpy })
    vi.mocked(db.update).mockReturnValueOnce({ set: setSpy } as never)
    return { setSpy, whereSpy }
  }

  function postVerifyEmail(token: string = VERIFY_TOKEN): Promise<Response> {
    return apiRequest('/v1/auth/verify-email', { method: 'POST', body: { token } })
  }

  async function expectRejectedLink(response: Response): Promise<void> {
    const errorBody = apiErrorBodySchema.parse(await response.json())
    expect(response.status).toBe(400)
    expect(errorBody.code).toBe(ErrorCode.BAD_REQUEST)
    expect(db.update).not.toHaveBeenCalled()
  }

  it('verifies the email on the first use of a valid link and returns the account id', async () => {
    mockUserTokenLookup(buildVerifyTokenOf(UNVERIFIED_USER))
    mockEmailVerification([{ id: VALID_USER.id }])

    const response = await postVerifyEmail()

    const body = verifyEmailResponseSchema.parse(await response.json())
    expect(response.status).toBe(200)
    expect(body).toEqual({
      message: 'Email verified successfully',
      userId: VALID_USER.id,
      alreadyVerified: false,
    })
  })

  it('counts the verification as an activity, keeps the token and derives the status from the row at write time', async () => {
    mockUserTokenLookup(
      buildVerifyTokenOf({ ...UNVERIFIED_USER, lastActiveAt: new Date('2020-01-01') }),
    )
    const { setSpy, whereSpy } = mockEmailVerification([{ id: VALID_USER.id }])

    await postVerifyEmail()

    const stored = setSpy.mock.calls[0]?.[0] as {
      emailVerifiedAt: Date
      lastActiveAt: Date
      userStatus: SQL
    }
    const status = new PgDialect().sqlToQuery(stored.userStatus)
    const where = renderSql(whereSpy.mock.calls[0]?.[0])
    expect(stored.emailVerifiedAt).toBeInstanceOf(Date)
    expect(stored.lastActiveAt).toBe(stored.emailVerifiedAt)
    expect(db.delete).not.toHaveBeenCalled()
    expect(status.sql).toContain('"users"."deleted_at" IS NOT NULL')
    expect(status.params).toEqual(['pending_deletion', 'banned', 'invited', 'active'])
    expect(where.sql).toBe('("users"."id" = $1 and "users"."email_verified_at" is null)')
    expect(where.params).toEqual([VALID_USER.id])
  })

  it('answers 200 alreadyVerified on a repeat use of an unexpired link, writing nothing', async () => {
    mockUserTokenLookup(buildVerifyTokenOf(VALID_USER))

    const response = await postVerifyEmail()

    const body = verifyEmailResponseSchema.parse(await response.json())
    expect(response.status).toBe(200)
    expect(body).toEqual({
      message: 'Email already verified',
      userId: VALID_USER.id,
      alreadyVerified: true,
    })
    expect(db.update).not.toHaveBeenCalled()
  })

  it('answers alreadyVerified when a concurrent use of the same link verified the email first', async () => {
    mockUserTokenLookup(buildVerifyTokenOf(UNVERIFIED_USER))
    mockEmailVerification([])

    const response = await postVerifyEmail()

    const body = verifyEmailResponseSchema.parse(await response.json())
    expect(response.status).toBe(200)
    expect(body).toEqual({
      message: 'Email already verified',
      userId: VALID_USER.id,
      alreadyVerified: true,
    })
  })

  it('looks an unexpired verification token up by its sha256 hash, never the raw token', async () => {
    mockUserTokenLookup(undefined)

    const before = Date.now()
    await postVerifyEmail()

    const lookup = renderTokenLookup()
    const [type, tokenHash, now] = lookup.params as [string, string, string]
    expect(lookup.sql).toBe(
      '("user_tokens"."type" = $1 and "user_tokens"."token_hash" = $2 and "user_tokens"."expires_at" > $3)',
    )
    expect(type).toBe('email_verification')
    expect(tokenHash).toBe(hashSha256Hex(VERIFY_TOKEN))
    expect(new Date(now).getTime()).toBeGreaterThanOrEqual(before)
  })

  it('returns 400 when the token is unknown, expired or was replaced by a newer resend', async () => {
    mockUserTokenLookup(undefined)

    await expectRejectedLink(await postVerifyEmail('00000000-0000-0000-0000-000000000000'))
  })

  it.each([
    [
      'a deleted',
      {
        ...VALID_USER,
        deletedAt: new Date('2024-02-01'),
        userStatus: 'pending_deletion' as const,
      },
    ],
    [
      'a banned verified',
      { ...VALID_USER, bannedAt: new Date('2024-02-01'), userStatus: 'banned' as const },
    ],
    [
      'a banned unverified',
      { ...UNVERIFIED_USER, bannedAt: new Date('2024-02-01'), userStatus: 'banned' as const },
    ],
  ])('returns 400 for %s account, never exposing its id', async (_case, user) => {
    mockUserTokenLookup(buildVerifyTokenOf(user))

    const response = await postVerifyEmail()

    expect(JSON.stringify(await response.clone().json())).not.toContain(VALID_USER.id)
    await expectRejectedLink(response)
  })

  it('returns 422 when token is not a valid uuid', async () => {
    const response = await postVerifyEmail('not-a-uuid')

    expect(response.status).toBe(422)
  })
})

describe('POST /v1/auth/resend-verification', () => {
  const GENERIC_BODY = {
    message:
      'If this email belongs to an account awaiting verification, a new verification link has been sent',
  }
  const RESEND_COOLDOWN_MS = RESEND_VERIFICATION_COOLDOWN_SECONDS * ONE_SECOND_MS

  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(sendMail).mockResolvedValue(MAIL_SENT)
  })

  function mockVerifyTokenRenewal(isRenewed = true) {
    return { lockSpy: mockMailRecipientLock(VALID_USER), ...mockUserTokenSave(isRenewed) }
  }

  function postResendVerification(
    body: unknown,
    headers: Record<string, string> = {},
  ): Promise<Response> {
    return apiRequest('/v1/auth/resend-verification', { method: 'POST', body, headers })
  }

  it('stores the hash of a fresh token for the full TTL and emails its link in French by default', async () => {
    const { valuesSpy, conflictSpy } = mockVerifyTokenRenewal()

    const before = Date.now()
    const response = await postResendVerification({ email: 'User@Example.com' })

    const body = (await response.json()) as { message: string; emailVerifyToken: string }
    const mail = await waitForSentMail()
    const stored = valuesSpy.mock.calls[0]?.[0]
    expect(response.status).toBe(200)
    expect(resendVerificationResponseSchema.parse(body)).toEqual(GENERIC_BODY)
    expect(body.emailVerifyToken).toMatch(UUID_REGEX)
    expect(stored).toMatchObject({
      userId: VALID_USER.id,
      type: 'email_verification',
      tokenHash: hashSha256Hex(body.emailVerifyToken),
    })
    expectExpiresInVerifyTtl(stored?.expiresAt, before)
    expect(conflictSpy.mock.calls[0]?.[0].set).toEqual({
      tokenHash: stored?.tokenHash,
      expiresAt: stored?.expiresAt,
    })
    expect(mail.to).toBe('user@example.com')
    expect(mail.text).toContain('Bonjour testuser,')
    expect(mail.subject).toBe('Confirmez votre adresse e-mail')
    expect(mail.html).toContain(
      `href="${WEB_APP_URL}/auth/verify-email#token=${body.emailVerifyToken}"`,
    )
  })

  it('sends the email in the language of the request', async () => {
    mockVerifyTokenRenewal()

    await postResendVerification(
      { email: 'user@example.com' },
      { 'Accept-Language': 'en-US,en;q=0.9' },
    )

    const mail = await waitForSentMail()
    expect(mail.subject).toBe('Confirm your email address')
    expect(mail.text).toContain('This link is valid for 24 hours.')
  })

  it('locks an active unverified account, then replaces its token only outside the 60 s cooldown', async () => {
    const { lockSpy, conflictSpy } = mockVerifyTokenRenewal()

    const before = Date.now()
    await postResendVerification({ email: 'user@example.com' })

    const lock = renderSql(lockSpy.mock.calls[0]?.[0])
    const conflict = conflictSpy.mock.calls[0]?.[0]
    const cooldown = renderSql(conflict?.setWhere)
    const verifyTtlMs = env.EMAIL_VERIFY_TOKEN_TTL_HOURS * ONE_HOUR_MS
    expect(db.transaction).toHaveBeenCalledOnce()
    expect(lock.sql).toBe(
      '("users"."email" = $1 and "users"."email_verified_at" is null and "users"."deleted_at" is null ' +
        'and "users"."banned_at" is null)',
    )
    expect(lock.params).toEqual(['user@example.com'])
    expect(conflict?.target).toEqual([userTokens.userId, userTokens.type])
    expect(cooldown.sql).toBe('"user_tokens"."expires_at" < $1')
    expectExpiresIn(
      verifyTtlMs - RESEND_COOLDOWN_MS,
      new Date(cooldown.params[0] as string),
      before,
    )
    expect(db.query.users.findFirst).not.toHaveBeenCalled()
  })

  it('answers the same body without token nor email when no account awaits verification (unknown, verified, banned, deleted)', async () => {
    mockUserLock(null)

    const response = await postResendVerification({ email: 'unknown@example.com' })

    await flushBackgroundWork()
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual(GENERIC_BODY)
    expect(db.insert).not.toHaveBeenCalled()
    expect(sendMail).not.toHaveBeenCalled()
  })

  it('answers the same body without token nor email during the cooldown', async () => {
    mockVerifyTokenRenewal(false)

    const response = await postResendVerification({ email: 'user@example.com' })

    await flushBackgroundWork()
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual(GENERIC_BODY)
    expect(sendMail).not.toHaveBeenCalled()
  })

  it('answers the same in production whether or not a link is sent, never echoing the token', async () => {
    const originalEnv = env.NODE_ENV
    env.NODE_ENV = NodeEnvs.PRODUCTION
    const readLogs = spyOnAllLogLevels()
    try {
      const { valuesSpy } = mockVerifyTokenRenewal()
      const renewed = await postResendVerification({ email: 'user@example.com' })
      await waitForSentMail()
      mockUserLock(null)
      const skipped = await postResendVerification({ email: 'unknown@example.com' })

      const emailedToken = readEmailedVerifyToken(await waitForSentMail())
      expect(renewed.status).toBe(skipped.status)
      expect(await renewed.json()).toEqual(GENERIC_BODY)
      expect(await skipped.json()).toEqual(GENERIC_BODY)
      expect(valuesSpy.mock.calls[0]?.[0].tokenHash).toBe(hashSha256Hex(emailedToken))
      expect(readLogs()).not.toContain(emailedToken)
      expect(readLogs()).not.toContain('user@example.com')
    } finally {
      env.NODE_ENV = originalEnv
    }
  })

  it('still answers 200 when storing the token fails, sending no link and logging no detail', async () => {
    vi.mocked(db.transaction).mockRejectedValueOnce(new Error('connection lost'))
    const readLogs = spyOnAllLogLevels()

    const response = await postResendVerification({ email: 'user@example.com' })

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual(GENERIC_BODY)
    expect(logger.error).toHaveBeenCalledWith({
      event: 'auth_verification_resend_failed',
      errorName: 'Error',
    })
    expect(sendMail).not.toHaveBeenCalled()
    expect(readLogs()).not.toContain('connection lost')
    expect(readLogs()).not.toContain('user@example.com')
  })

  it('invalidates the previous link: only the token of the latest resend matches the stored hash', async () => {
    const previousToken = '00000000-0000-4000-8000-000000000099'
    const { valuesSpy } = mockVerifyTokenRenewal()
    const resendBody = (await (
      await postResendVerification({ email: 'user@example.com' })
    ).json()) as { emailVerifyToken: string }
    const storedHash = valuesSpy.mock.calls[0]?.[0].tokenHash

    mockUserTokenLookup(undefined)
    const previousAttempt = await apiRequest('/v1/auth/verify-email', {
      method: 'POST',
      body: { token: previousToken },
    })
    const previousLookup = renderTokenLookup()

    expect(previousAttempt.status).toBe(400)
    expect(previousLookup.params).toContain(hashSha256Hex(previousToken))
    expect(previousLookup.params).not.toContain(storedHash)
    expect(hashSha256Hex(resendBody.emailVerifyToken)).toBe(storedHash)
  })

  it.each([
    ['malformed', { email: 'not-an-email' }],
    ['missing', {}],
  ])(
    'returns 422 with the validation envelope when the email is %s, touching nothing',
    async (_case, body) => {
      const response = await postResendVerification(body)

      const errorBody = apiErrorBodySchema.parse(await response.json())
      const { issues } = validationErrorMetadataSchema.parse(errorBody.metadata)
      expect(response.status).toBe(422)
      expect(errorBody.code).toBe(ErrorCode.UNPROCESSABLE_ENTITY)
      expect(issues.map((issue) => issue.path)).toEqual(['email'])
      expect(db.transaction).not.toHaveBeenCalled()
    },
  )
})

describe('POST /v1/auth/login', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('returns 200 with accessToken, refreshToken, and user when credentials are valid', async () => {
    const bcrypt = await import('bcryptjs')
    const hash = await bcrypt.default.hash('securepassword123', 4)
    const userWithHash = { ...VALID_USER, passwordHash: hash }

    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(userWithHash)
    mockInsertNoReturning()

    const response = await apiRequest('/v1/auth/login', {
      method: 'POST',
      body: { email: 'user@example.com', password: 'securepassword123' },
    })

    const body = loginResponseSchema.parse(await response.json())
    expect(response.status).toBe(200)
    expect(body.user.createdAt).toEqual(VALID_USER.createdAt)
    expect(typeof body.accessToken).toBe('string')
    expect(typeof body.refreshToken).toBe('string')
    expect(body.refreshToken.length).toBeGreaterThan(0)
    expect(body.user.email).toBe('user@example.com')
  })

  describe('account locale', () => {
    async function loginWithLanguage(
      locale: User['locale'],
    ): Promise<{ response: Response; setSpy: ReturnType<typeof vi.fn> }> {
      const bcrypt = await import('bcryptjs')
      const hash = await bcrypt.default.hash('securepassword123', 4)
      const loggedUser = { ...VALID_USER, passwordHash: hash, locale }
      vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(loggedUser)
      mockInsertNoReturning()
      const returning = vi.fn().mockResolvedValue([loggedUser])
      const setSpy = vi.fn().mockReturnValue({ where: vi.fn().mockReturnValue({ returning }) })
      vi.mocked(db.update).mockReturnValue({ set: setSpy } as never)

      const response = await apiRequest('/v1/auth/login', {
        method: 'POST',
        headers: { 'Accept-Language': 'en-GB,en;q=0.9' },
        body: { email: 'user@example.com', password: 'securepassword123' },
      })
      return { response, setSpy }
    }

    it('adopts the browser language for an account that never chose a locale', async () => {
      const { response, setSpy } = await loginWithLanguage(null)

      expect(response.status).toBe(200)
      expect(setSpy).toHaveBeenCalledWith({ locale: 'en' })
    })

    it('keeps a locale the user already has', async () => {
      const { response, setSpy } = await loginWithLanguage('fr')

      expect(response.status).toBe(200)
      expect(setSpy).not.toHaveBeenCalledWith({ locale: 'en' })
    })
  })

  it('bumps lastActiveAt on login and reactivates an inactive account in the same update', async () => {
    const bcrypt = await import('bcryptjs')
    const hash = await bcrypt.default.hash('securepassword123', 4)
    const loggedUser = {
      ...VALID_USER,
      passwordHash: hash,
      userStatus: 'inactive' as const,
      lastActiveAt: null,
    }
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(loggedUser)
    mockInsertNoReturning()
    const recordedActivityAt = new Date('2026-11-26T12:00:00Z')
    const updatedRow = {
      ...loggedUser,
      lastActiveAt: recordedActivityAt,
      userStatus: 'active' as const,
    }
    const returning = vi.fn().mockResolvedValue([updatedRow])
    const setSpy = vi.fn().mockReturnValue({ where: vi.fn().mockReturnValue({ returning }) })
    vi.mocked(db.update).mockReturnValue({ set: setSpy } as never)

    const response = await apiRequest('/v1/auth/login', {
      method: 'POST',
      body: { email: 'user@example.com', password: 'securepassword123' },
    })

    const stored = setSpy.mock.calls.map(
      (call) => call[0] as { lastActiveAt?: Date; userStatus?: SQL },
    )
    const activityWrite = stored.find((fields) => fields.lastActiveAt !== undefined)
    const body = loginResponseSchema.parse(await response.json())
    expect(response.status).toBe(200)
    expect(body.user.lastActiveAt).toEqual(recordedActivityAt)
    expect(activityWrite?.lastActiveAt).toBeInstanceOf(Date)
    expect(
      activityWrite?.userStatus && new PgDialect().sqlToQuery(activityWrite.userStatus),
    ).toMatchObject({
      sql: 'CASE WHEN "users"."user_status" = $1 THEN $2::user_status ELSE "users"."user_status" END',
      params: ['inactive', 'active'],
    })
  })

  it('returns the uploaded avatar with the user on login', async () => {
    const bcrypt = await import('bcryptjs')
    const hash = await bcrypt.default.hash('securepassword123', 4)
    const avatarImage = {
      id: '00000000-0000-0000-0000-00000000e002',
      hash: 'f'.repeat(64),
      fileKey: 'ff/ff/' + 'f'.repeat(64),
      mime: 'image/png',
      sizeBytes: 4,
      width: 640,
      height: 480,
      uploadedBy: VALID_USER.id,
      createdAt: new Date('2024-05-01'),
      updatedAt: new Date('2024-05-01'),
    }

    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce({
      ...VALID_USER,
      passwordHash: hash,
      avatarImageId: avatarImage.id,
      avatarImage,
    } as never)
    mockInsertNoReturning()

    const response = await apiRequest('/v1/auth/login', {
      method: 'POST',
      body: { email: 'user@example.com', password: 'securepassword123' },
    })

    const body = loginResponseSchema.parse(await response.json())
    expect(response.status).toBe(200)
    expect(body.user.avatar?.id).toBe(avatarImage.id)
    expect(body.user.avatar?.createdAt).toEqual(avatarImage.createdAt)
  })

  it('returns 422 with the SDK error envelope and metadata.issues when the body is invalid', async () => {
    const response = await apiRequest('/v1/auth/login', {
      method: 'POST',
      body: { email: 'not-an-email', password: '' },
    })

    const body = apiErrorBodySchema.parse(await response.json())
    const { issues } = validationErrorMetadataSchema.parse(body.metadata)
    expect(response.status).toBe(422)
    expect(body.code).toBe(ErrorCode.UNPROCESSABLE_ENTITY)
    expect(issues.map((issue) => issue.path)).toEqual(['email', 'password'])
  })

  it('returns 401 when email is unknown', async () => {
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(undefined)

    const response = await apiRequest('/v1/auth/login', {
      method: 'POST',
      body: { email: 'unknown@example.com', password: 'somepassword' },
    })

    expect(response.status).toBe(401)
  })

  it('returns 401 when password is incorrect', async () => {
    const bcrypt = await import('bcryptjs')
    const hash = await bcrypt.default.hash('correctpassword', 4)
    const userWithHash = { ...VALID_USER, passwordHash: hash }
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(userWithHash)

    const response = await apiRequest('/v1/auth/login', {
      method: 'POST',
      body: { email: 'user@example.com', password: 'wrongpassword' },
    })

    expect(response.status).toBe(401)
  })

  it('returns 403 EMAIL_NOT_VERIFIED for an unverified account past the grace period', async () => {
    const response = await postLoginAs(buildUnverifiedFields(new Date('2024-01-01')))

    const body = apiErrorBodySchema.parse(await response.json())
    expect(response.status).toBe(403)
    expect(body.code).toBe(ErrorCode.EMAIL_NOT_VERIFIED)
    expect(db.insert).not.toHaveBeenCalled()
  })

  it('returns 200 with both tokens for an unverified account inside the grace period', async () => {
    const createdAt = new Date(Date.now() - ONE_DAY_MS)

    const response = await postLoginAs(buildUnverifiedFields(createdAt))

    const body = loginResponseSchema.parse(await response.json())
    expect(response.status).toBe(200)
    expect(body.accessToken.length).toBeGreaterThan(0)
    expect(body.refreshToken).toMatch(/^[a-f0-9]{64}$/)
    expect(body.user.emailVerificationDeadlineAt).toEqual(
      new Date(createdAt.getTime() + computeGracePeriodMs()),
    )
  })

  it('exposes a null email verification deadline once the email is verified', async () => {
    const response = await postLoginAs({})

    const body = loginResponseSchema.parse(await response.json())
    expect(response.status).toBe(200)
    expect(body.user.emailVerificationDeadlineAt).toBeNull()
  })

  it('reports a banned unverified account as banned, inside or past the grace period', async () => {
    const bannedAt = new Date('2024-01-01')
    const insideGrace = await postLoginAs({ ...buildUnverifiedFields(new Date()), bannedAt })
    const pastGrace = await postLoginAs({
      ...buildUnverifiedFields(new Date('2024-01-01')),
      bannedAt,
    })

    const bodies = [
      apiErrorBodySchema.parse(await insideGrace.json()),
      apiErrorBodySchema.parse(await pastGrace.json()),
    ]
    expect([insideGrace.status, pastGrace.status]).toEqual([403, 403])
    expect(bodies.map((body) => body.code)).toEqual([
      ErrorCode.ACCOUNT_BANNED,
      ErrorCode.ACCOUNT_BANNED,
    ])
  })

  it('returns 403 when account is banned', async () => {
    const bcrypt = await import('bcryptjs')
    const hash = await bcrypt.default.hash('securepassword123', 4)
    const bannedUser = { ...VALID_USER, passwordHash: hash, bannedAt: new Date('2024-01-01') }
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(bannedUser)

    const response = await apiRequest('/v1/auth/login', {
      method: 'POST',
      body: { email: 'user@example.com', password: 'securepassword123' },
    })

    expect(response.status).toBe(403)
  })
})

describe('POST /v1/auth/logout', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('returns 200 with message and runs transaction when logout is successful', async () => {
    const token = await generateTestToken(VALID_USER.id)
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(VALID_USER)
    vi.mocked(db.query.accessTokens.findFirst).mockResolvedValueOnce(ACCESS_TOKEN_ENTRY)

    const response = await apiRequest('/v1/auth/logout', { method: 'POST', token })

    const body = logoutResponseSchema.parse(await response.json())
    expect(response.status).toBe(200)
    expect(body.message).toBe('Logged out successfully')
    expect(vi.mocked(db.transaction)).toHaveBeenCalledOnce()
  })

  it('returns 401 when no authorization header is provided', async () => {
    const response = await apiRequest('/v1/auth/logout', { method: 'POST' })
    expect(response.status).toBe(401)
  })

  it('returns 401 when JWT is expired', async () => {
    const token = await generateTestToken(VALID_USER.id, { expired: true })

    const response = await apiRequest('/v1/auth/logout', { method: 'POST', token })

    expect(response.status).toBe(401)
  })

  it('returns 401 when JWT has no jti claim', async () => {
    const token = await generateTestToken(VALID_USER.id, { includeJti: false })

    const response = await apiRequest('/v1/auth/logout', { method: 'POST', token })

    expect(response.status).toBe(401)
  })

  it('returns 401 when token is not active', async () => {
    const token = await generateTestToken(VALID_USER.id)
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(VALID_USER)
    vi.mocked(db.query.accessTokens.findFirst).mockResolvedValueOnce(undefined)

    const response = await apiRequest('/v1/auth/logout', { method: 'POST', token })

    expect(response.status).toBe(401)
  })

  it('returns 500 when the logout transaction fails', async () => {
    const token = await generateTestToken(VALID_USER.id)
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(VALID_USER)
    vi.mocked(db.query.accessTokens.findFirst).mockResolvedValueOnce(ACCESS_TOKEN_ENTRY)
    vi.mocked(db.transaction).mockRejectedValueOnce(new Error('DB error'))

    const response = await apiRequest('/v1/auth/logout', { method: 'POST', token })

    expect(response.status).toBe(500)
  })

  it('revokes the refresh token when refreshToken is provided in the body', async () => {
    const token = await generateTestToken(VALID_USER.id)
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(VALID_USER)
    vi.mocked(db.query.accessTokens.findFirst).mockResolvedValueOnce(ACCESS_TOKEN_ENTRY)

    const txUpdate = vi.fn(() => ({
      set: vi.fn(() => ({ where: vi.fn(() => Promise.resolve([])) })),
    }))
    const txDelete = vi.fn(() => ({ where: vi.fn(() => Promise.resolve([])) }))
    vi.mocked(db.transaction).mockImplementationOnce((async (
      callback: (tx: unknown) => Promise<unknown>,
    ) => {
      return callback({ delete: txDelete, update: txUpdate, insert: vi.fn() })
    }) as never)

    const response = await apiRequest('/v1/auth/logout', {
      method: 'POST',
      token,
      body: { refreshToken: 'some-refresh-token' },
    })

    expect(response.status).toBe(200)
    expect(txDelete).toHaveBeenCalledTimes(1)
    expect(txUpdate).toHaveBeenCalledTimes(2)
  })

  it('does not touch refresh_tokens when the body has no refreshToken', async () => {
    const token = await generateTestToken(VALID_USER.id)
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(VALID_USER)
    vi.mocked(db.query.accessTokens.findFirst).mockResolvedValueOnce(ACCESS_TOKEN_ENTRY)

    const txUpdate = vi.fn(() => ({
      set: vi.fn(() => ({ where: vi.fn(() => Promise.resolve([])) })),
    }))
    const txDelete = vi.fn(() => ({ where: vi.fn(() => Promise.resolve([])) }))
    vi.mocked(db.transaction).mockImplementationOnce((async (
      callback: (tx: unknown) => Promise<unknown>,
    ) => {
      return callback({ delete: txDelete, update: txUpdate, insert: vi.fn() })
    }) as never)

    const response = await apiRequest('/v1/auth/logout', { method: 'POST', token })

    expect(response.status).toBe(200)
    expect(txDelete).toHaveBeenCalledTimes(1)
    expect(txUpdate).toHaveBeenCalledTimes(1)
  })

  it('returns 422 when refreshToken is an empty string', async () => {
    const token = await generateTestToken(VALID_USER.id)
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(VALID_USER)
    vi.mocked(db.query.accessTokens.findFirst).mockResolvedValueOnce(ACCESS_TOKEN_ENTRY)

    const response = await apiRequest('/v1/auth/logout', {
      method: 'POST',
      token,
      body: { refreshToken: '' },
    })

    expect(response.status).toBe(422)
  })
})

describe('POST /v1/auth/forgot-password', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(sendMail).mockResolvedValue(MAIL_SENT)
  })

  it('emails a web app reset link whose token hash is stored for 1 hour', async () => {
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(VALID_USER)
    const { valuesSpy, conflictSpy } = mockUserTokenSave()

    const before = Date.now()
    const response = await postForgotPassword('user@example.com')

    const body = (await response.json()) as { passwordResetToken: string }
    const mail = await waitForSentMail()
    const resetUrl = `${WEB_APP_URL}/auth/reset-password#token=${body.passwordResetToken}`
    const stored = valuesSpy.mock.calls[0]?.[0]
    expect(mail.to).toBe('user@example.com')
    expect(mail.text).toContain('Bonjour testuser,')
    expect(mail.subject).toBe('Réinitialisez votre mot de passe Keimêlion')
    expect(mail.html).toContain(`href="${resetUrl}"`)
    expect(mail.text).toContain(`Choisir un nouveau mot de passe :\n${resetUrl}`)
    expect(mail.text).toContain("Ce lien est valable 1 heure et ne fonctionne qu'une seule fois.")
    expect(mail.text).toContain('vous pourrez en demander un nouveau avec « Mot de passe oublié »')
    expect(stored).toMatchObject({
      userId: VALID_USER.id,
      type: 'password_reset',
      tokenHash: hashSha256Hex(body.passwordResetToken),
    })
    expectExpiresIn(ONE_HOUR_MS, stored?.expiresAt, before)
    expect(conflictSpy.mock.calls[0]?.[0]).toEqual({
      target: [userTokens.userId, userTokens.type],
      set: { tokenHash: stored?.tokenHash, expiresAt: stored?.expiresAt },
    })
  })

  it('sends the reset email in the language of the request', async () => {
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(VALID_USER)
    mockUserTokenSave()

    await postForgotPassword('user@example.com', { 'Accept-Language': 'en' })

    const mail = await waitForSentMail()
    expect(mail.subject).toBe('Reset your Keimêlion password')
    expect(mail.text).toContain('This link is valid for 1 hour and can only be used once.')
  })

  it.each(['moderator', 'admin'] as const)(
    'links a %s to the Backoffice reset-password page',
    async (role) => {
      vi.mocked(db.query.users.findFirst).mockResolvedValueOnce({ ...VALID_USER, role })
      mockUserTokenSave()

      const response = await postForgotPassword('user@example.com')

      const body = (await response.json()) as { passwordResetToken: string }
      const mail = await waitForSentMail()
      expect(mail.html).toContain(
        `href="${BACKOFFICE_URL}/reset-password?token=${body.passwordResetToken}"`,
      )
      expect(mail.text).not.toContain(`${WEB_APP_URL}/auth/reset-password`)
    },
  )

  it('sends nothing and stores nothing for an unknown address, with the same response body', async () => {
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(undefined)

    const response = await postForgotPassword('unknown@example.com')

    await flushBackgroundWork()
    expect(await response.json()).toEqual({
      message: 'If this email is registered, a reset link has been sent',
    })
    expect(sendMail).not.toHaveBeenCalled()
    expect(db.insert).not.toHaveBeenCalled()
  })

  it('answers the same in production whether or not the account exists', async () => {
    const originalEnv = env.NODE_ENV
    env.NODE_ENV = NodeEnvs.PRODUCTION
    try {
      vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(VALID_USER)
      mockUserTokenSave()
      const known = await postForgotPassword('user@example.com')
      vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(undefined)
      const unknown = await postForgotPassword('unknown@example.com')

      expect(known.status).toBe(unknown.status)
      expect(await known.json()).toEqual(await unknown.json())
      await waitForSentMail()
    } finally {
      env.NODE_ENV = originalEnv
    }
  })

  it('keeps the token and the recipient out of the production logs', async () => {
    const originalEnv = env.NODE_ENV
    env.NODE_ENV = NodeEnvs.PRODUCTION
    const readLogs = spyOnAllLogLevels()
    try {
      vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(VALID_USER)
      const { valuesSpy } = mockUserTokenSave()
      vi.mocked(sendMail).mockResolvedValueOnce({ isSuccess: false, reason: 'provider_error' })

      const response = await postForgotPassword('user@example.com')

      const emailedToken = /#token=([a-f0-9]+)/.exec((await waitForSentMail()).text)?.[1] ?? ''
      await vi.waitFor(() => {
        expect(logger.warn).toHaveBeenCalledWith({
          event: 'auth_password_reset_email_failed',
          reason: 'provider_error',
        })
      })
      expect(response.status).toBe(200)
      expect(valuesSpy.mock.calls[0]?.[0].tokenHash).toBe(hashSha256Hex(emailedToken))
      expect(readLogs()).not.toContain(emailedToken)
      expect(readLogs()).not.toContain('user@example.com')
    } finally {
      env.NODE_ENV = originalEnv
    }
  })

  it('still answers 200 when storing the token fails, and sends no link', async () => {
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(VALID_USER)
    vi.mocked(db.insert).mockImplementationOnce(() => {
      throw new Error('connection lost')
    })
    const readLogs = spyOnAllLogLevels()

    const response = await postForgotPassword('user@example.com')

    expect(response.status).toBe(200)
    await vi.waitFor(() => {
      expect(logger.error).toHaveBeenCalledWith({
        event: 'auth_password_reset_failed',
        errorName: 'Error',
      })
    })
    expect(sendMail).not.toHaveBeenCalled()
    expect(readLogs()).not.toContain('connection lost')
  })

  it('returns 200 with generic message for a registered email user', async () => {
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(VALID_USER)
    mockUserTokenSave()

    const response = await apiRequest('/v1/auth/forgot-password', {
      method: 'POST',
      body: { email: 'user@example.com' },
    })

    const body = (await response.json()) as { message: string; passwordResetToken?: string }
    expect(response.status).toBe(200)
    expect(forgotPasswordResponseSchema.parse(body).message).toBe(
      'If this email is registered, a reset link has been sent',
    )
    expect(body.passwordResetToken).toMatch(/^[a-f0-9]{64}$/)
  })

  it('does not include passwordResetToken when the email is unknown', async () => {
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(undefined)

    const response = await apiRequest('/v1/auth/forgot-password', {
      method: 'POST',
      body: { email: 'unknown@example.com' },
    })

    const body = (await response.json()) as { message: string; passwordResetToken?: string }
    expect(response.status).toBe(200)
    expect(body.passwordResetToken).toBeUndefined()
  })

  it('does not leak passwordResetToken in production', async () => {
    const originalEnv = env.NODE_ENV
    env.NODE_ENV = NodeEnvs.PRODUCTION
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(VALID_USER)
    mockUserTokenSave()

    try {
      const response = await apiRequest('/v1/auth/forgot-password', {
        method: 'POST',
        body: { email: 'user@example.com' },
      })

      const body = (await response.json()) as { message: string; passwordResetToken?: string }
      expect(response.status).toBe(200)
      expect(body.passwordResetToken).toBeUndefined()
    } finally {
      env.NODE_ENV = originalEnv
    }
  })

  it('returns 200 with generic message when email is unknown', async () => {
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(undefined)

    const response = await apiRequest('/v1/auth/forgot-password', {
      method: 'POST',
      body: { email: 'unknown@example.com' },
    })

    const body = (await response.json()) as { message: string }
    expect(response.status).toBe(200)
    expect(body.message).toBe('If this email is registered, a reset link has been sent')
  })

  it('sends the reset link to an account created with an external provider, which has no password', async () => {
    const externalUser = { ...VALID_USER, passwordHash: null }
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(externalUser)
    mockUserTokenSave()

    const response = await apiRequest('/v1/auth/forgot-password', {
      method: 'POST',
      body: { email: 'user@example.com' },
    })

    const body = (await response.json()) as { message: string; passwordResetToken?: string }
    expect(response.status).toBe(200)
    expect(body.message).toBe('If this email is registered, a reset link has been sent')
    expect(body.passwordResetToken).toBeDefined()
  })

  it('never replaces the link of a pending invitation', async () => {
    const invitedUser = { ...VALID_USER, passwordHash: null, activatedAt: null }
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(invitedUser)

    const response = await apiRequest('/v1/auth/forgot-password', {
      method: 'POST',
      body: { email: 'user@example.com' },
    })

    expect(response.status).toBe(200)
    expect(db.insert).not.toHaveBeenCalled()
  })

  it('returns 422 when email is malformed', async () => {
    const response = await apiRequest('/v1/auth/forgot-password', {
      method: 'POST',
      body: { email: 'not-an-email' },
    })

    expect(response.status).toBe(422)
  })

  it('returns 422 when email is missing', async () => {
    const response = await apiRequest('/v1/auth/forgot-password', {
      method: 'POST',
      body: {},
    })

    expect(response.status).toBe(422)
  })
})

describe('POST /v1/auth/reset-password', () => {
  const RAW_RESET_TOKEN = 'valid-raw-token-64-chars-long-at-least-to-pass'
  const RESET_TOKEN_HASH = hashSha256Hex(RAW_RESET_TOKEN)

  beforeEach(() => {
    vi.clearAllMocks()
  })

  function mockResetTokenOf(user: User): void {
    mockUserTokenLookup({
      userId: user.id,
      type: 'password_reset',
      tokenHash: RESET_TOKEN_HASH,
      expiresAt: new Date(Date.now() + ONE_HOUR_MS),
      createdAt: new Date('2024-01-01'),
      updatedAt: new Date('2024-01-01'),
      user,
    })
  }

  // isConsumed false: another request used, replaced or cancelled the link since the lookup
  function mockResetPasswordWrites(isConsumed = true) {
    const setSpy = vi.fn((_fields: object) => ({ where: () => Promise.resolve() }))
    vi.mocked(db.update).mockReturnValue({ set: setSpy } as never)
    const deletedRows = isConsumed ? [{ userId: VALID_USER.id }] : []
    const deleteWhereSpy = vi.fn((_condition: SQL) => ({
      returning: () => Promise.resolve(deletedRows),
    }))
    vi.mocked(db.delete).mockReturnValue({ where: deleteWhereSpy } as never)
    const lockSpy = mockUserLock(VALID_USER.id)
    return { setSpy, deleteWhereSpy, lockSpy }
  }

  function postResetPassword(): Promise<Response> {
    return apiRequest('/v1/auth/reset-password', {
      method: 'POST',
      body: { passwordResetToken: RAW_RESET_TOKEN, password: 'newpassword123' },
    })
  }

  async function expectInvalidResetToken(response: Response): Promise<void> {
    expect(response.status).toBe(400)
    expect(apiErrorBodySchema.parse(await response.json()).code).toBe(ErrorCode.INVALID_RESET_TOKEN)
    expect(db.update).not.toHaveBeenCalled()
  }

  it('returns 200 and resets password when token is valid', async () => {
    mockResetTokenOf(VALID_USER)
    mockResetPasswordWrites()

    const response = await postResetPassword()

    const body = resetPasswordResponseSchema.parse(await response.json())
    const lookup = renderTokenLookup()
    expect(response.status).toBe(200)
    expect(body.message).toBe('Password reset successfully')
    expect(lookup.sql).toContain('"user_tokens"."expires_at" > $3')
    expect(lookup.params.slice(0, 2)).toEqual(['password_reset', RESET_TOKEN_HASH])
  })

  it('cancels a pending email change, uses the token up and signs the user out everywhere, in one transaction', async () => {
    mockResetTokenOf(VALID_USER)
    const { deleteWhereSpy, lockSpy } = mockResetPasswordWrites()

    const response = await postResetPassword()

    const consumed = renderSql(deleteWhereSpy.mock.calls[1]?.[0])
    expect(response.status).toBe(200)
    expect(db.transaction).toHaveBeenCalledOnce()
    expect(lockSpy).toHaveBeenCalledOnce()
    expect(db.update).toHaveBeenCalledOnce()
    expect(vi.mocked(db.delete).mock.calls.map(([table]) => table)).toEqual([
      emailChangeRequests,
      userTokens,
      accessTokens,
      refreshTokens,
      extensionCodes,
    ])
    expect(consumed.sql).toBe(
      '("user_tokens"."user_id" = $1 and "user_tokens"."type" = $2 and "user_tokens"."token_hash" = $3 ' +
        'and "user_tokens"."expires_at" > $4)',
    )
    expect(consumed.params.slice(0, 3)).toEqual([VALID_USER.id, 'password_reset', RESET_TOKEN_HASH])
  })

  it('returns 400 and keeps the password when a concurrent request used or replaced the link first', async () => {
    mockResetTokenOf(VALID_USER)
    mockResetPasswordWrites(false)

    await expectInvalidResetToken(await postResetPassword())

    expect(db.delete).not.toHaveBeenCalledWith(refreshTokens)
  })

  it('activates a pending staff account on its first password, as an activity, keeping a concurrent ban', async () => {
    mockResetTokenOf({
      ...VALID_USER,
      role: 'moderator',
      activatedAt: null,
      userStatus: 'invited',
      createdAt: new Date(),
    })
    const { setSpy } = mockResetPasswordWrites()

    const response = await postResetPassword()

    const stored = setSpy.mock.calls[0]?.[0] as { lastActiveAt: Date; userStatus: SQL }
    const status = new PgDialect().sqlToQuery(stored.userStatus)
    expect(response.status).toBe(200)
    expect(stored.lastActiveAt).toBeInstanceOf(Date)
    expect(status.sql).toContain('"users"."banned_at" IS NOT NULL')
    expect(status.params).toEqual(['pending_deletion', 'banned', 'unverified', 'active'])
  })

  it('keeps the first activation date of an already activated account', async () => {
    mockResetTokenOf(VALID_USER)
    const { setSpy } = mockResetPasswordWrites()

    await postResetPassword()

    const stored = setSpy.mock.calls[0]?.[0] as { activatedAt: SQL }
    expect(new PgDialect().sqlToQuery(stored.activatedAt).sql).toBe(
      'COALESCE("users"."activated_at", $1::timestamptz)',
    )
  })

  it('returns 400 when the token is unknown, expired, used or replaced', async () => {
    mockUserTokenLookup(undefined)

    await expectInvalidResetToken(await postResetPassword())

    expect(db.transaction).not.toHaveBeenCalled()
  })

  it('returns 422 when password is too short', async () => {
    const response = await apiRequest('/v1/auth/reset-password', {
      method: 'POST',
      body: { passwordResetToken: 'some-token', password: 'short' },
    })

    expect(response.status).toBe(422)
  })

  it('returns 422 when password is missing', async () => {
    const response = await apiRequest('/v1/auth/reset-password', {
      method: 'POST',
      body: { passwordResetToken: 'some-token' },
    })

    expect(response.status).toBe(422)
  })

  it('returns 422 when passwordResetToken is missing', async () => {
    const response = await apiRequest('/v1/auth/reset-password', {
      method: 'POST',
      body: { password: 'newpassword123' },
    })

    expect(response.status).toBe(422)
  })
})

describe('POST /v1/auth/refresh', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('returns 200 with a new accessToken and a rotated refreshToken inside a single transaction', async () => {
    const submittedRefreshToken = 'some-valid-raw-token'
    vi.mocked(db.query.refreshTokens.findFirst).mockResolvedValueOnce(VALID_REFRESH_TOKEN_ROW)
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(VALID_USER)

    const response = await apiRequest('/v1/auth/refresh', {
      method: 'POST',
      body: { refreshToken: submittedRefreshToken },
    })

    const body = refreshResponseSchema.parse(await response.json())
    expect(response.status).toBe(200)
    expect(typeof body.accessToken).toBe('string')
    expect(body.accessToken.length).toBeGreaterThan(0)
    expect(body.refreshToken).not.toBe(submittedRefreshToken)
    expect(body.refreshToken).toMatch(/^[a-f0-9]{64}$/)
    expect(vi.mocked(db.transaction)).toHaveBeenCalledOnce()
  })

  it('returns 401 when refreshToken is not found', async () => {
    vi.mocked(db.query.refreshTokens.findFirst).mockResolvedValueOnce(undefined)

    const response = await apiRequest('/v1/auth/refresh', {
      method: 'POST',
      body: { refreshToken: 'unknown-token' },
    })

    expect(response.status).toBe(401)
  })

  it('returns 401 when refreshToken is revoked', async () => {
    const revokedToken = { ...VALID_REFRESH_TOKEN_ROW, revokedAt: new Date('2024-01-01') }
    vi.mocked(db.query.refreshTokens.findFirst).mockResolvedValueOnce(revokedToken)

    const response = await apiRequest('/v1/auth/refresh', {
      method: 'POST',
      body: { refreshToken: 'revoked-token' },
    })

    expect(response.status).toBe(401)
  })

  it('returns 401 when refreshToken is expired', async () => {
    const expiredToken = { ...VALID_REFRESH_TOKEN_ROW, expiresAt: new Date(Date.now() - 1000) }
    vi.mocked(db.query.refreshTokens.findFirst).mockResolvedValueOnce(expiredToken)

    const response = await apiRequest('/v1/auth/refresh', {
      method: 'POST',
      body: { refreshToken: 'expired-token' },
    })

    expect(response.status).toBe(401)
  })

  it('returns 401 when user is soft-deleted', async () => {
    vi.mocked(db.query.refreshTokens.findFirst).mockResolvedValueOnce(VALID_REFRESH_TOKEN_ROW)
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce({
      ...VALID_USER,
      deletedAt: new Date('2024-01-01'),
    })

    const response = await apiRequest('/v1/auth/refresh', {
      method: 'POST',
      body: { refreshToken: 'some-token' },
    })

    expect(response.status).toBe(401)
  })

  it('returns 403 when user is banned', async () => {
    vi.mocked(db.query.refreshTokens.findFirst).mockResolvedValueOnce(VALID_REFRESH_TOKEN_ROW)
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce({
      ...VALID_USER,
      bannedAt: new Date('2024-01-01'),
    })

    const response = await apiRequest('/v1/auth/refresh', {
      method: 'POST',
      body: { refreshToken: 'some-token' },
    })

    expect(response.status).toBe(403)
  })

  it('returns 403 EMAIL_NOT_VERIFIED for an unverified account past the grace period, without rotating nor revoking the token', async () => {
    vi.mocked(db.query.refreshTokens.findFirst).mockResolvedValueOnce(VALID_REFRESH_TOKEN_ROW)
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce({
      ...VALID_USER,
      emailVerifiedAt: null,
      userStatus: 'unverified' as const,
    })

    const response = await apiRequest('/v1/auth/refresh', {
      method: 'POST',
      body: { refreshToken: 'register-refresh-token' },
    })

    const body = apiErrorBodySchema.parse(await response.json())
    expect(response.status).toBe(403)
    expect(body.code).toBe(ErrorCode.EMAIL_NOT_VERIFIED)
    expect(db.transaction).not.toHaveBeenCalled()
    expect(db.update).not.toHaveBeenCalled()
    expect(db.insert).not.toHaveBeenCalled()
  })

  it('accepts the same refresh token once the email is verified', async () => {
    vi.mocked(db.query.refreshTokens.findFirst)
      .mockResolvedValueOnce(VALID_REFRESH_TOKEN_ROW)
      .mockResolvedValueOnce(VALID_REFRESH_TOKEN_ROW)
    vi.mocked(db.query.users.findFirst)
      .mockResolvedValueOnce({
        ...VALID_USER,
        emailVerifiedAt: null,
        userStatus: 'unverified' as const,
      })
      .mockResolvedValueOnce(VALID_USER)
    const request = { method: 'POST', body: { refreshToken: 'register-refresh-token' } } as const

    const beforeVerification = await apiRequest('/v1/auth/refresh', request)
    const afterVerification = await apiRequest('/v1/auth/refresh', request)

    const body = refreshResponseSchema.parse(await afterVerification.json())
    expect(beforeVerification.status).toBe(403)
    expect(afterVerification.status).toBe(200)
    expect(body.refreshToken).toMatch(/^[a-f0-9]{64}$/)
    expect(db.transaction).toHaveBeenCalledOnce()
  })

  it('returns 200 and rotates the token for an unverified account inside the grace period', async () => {
    const response = await postRefreshAs(buildUnverifiedFields(new Date(Date.now() - ONE_DAY_MS)))

    const body = refreshResponseSchema.parse(await response.json())
    expect(response.status).toBe(200)
    expect(body.refreshToken).toMatch(/^[a-f0-9]{64}$/)
    expect(db.transaction).toHaveBeenCalledOnce()
  })

  it('reports a banned unverified account inside the grace period as banned', async () => {
    const response = await postRefreshAs({
      ...buildUnverifiedFields(new Date()),
      bannedAt: new Date('2024-01-01'),
    })

    const body = apiErrorBodySchema.parse(await response.json())
    expect(response.status).toBe(403)
    expect(body.code).toBe(ErrorCode.ACCOUNT_BANNED)
  })

  it('reports a banned unverified account as banned', async () => {
    vi.mocked(db.query.refreshTokens.findFirst).mockResolvedValueOnce(VALID_REFRESH_TOKEN_ROW)
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce({
      ...VALID_USER,
      emailVerifiedAt: null,
      bannedAt: new Date('2024-01-01'),
    })

    const response = await apiRequest('/v1/auth/refresh', {
      method: 'POST',
      body: { refreshToken: 'some-token' },
    })

    const body = apiErrorBodySchema.parse(await response.json())
    expect(response.status).toBe(403)
    expect(body.code).toBe(ErrorCode.ACCOUNT_BANNED)
  })

  it('returns 422 when refreshToken field is missing', async () => {
    const response = await apiRequest('/v1/auth/refresh', {
      method: 'POST',
      body: {},
    })

    expect(response.status).toBe(422)
  })
})

describe('email verification grace period boundary', () => {
  const now = new Date()
  const originalGraceDays = env.EMAIL_VERIFICATION_GRACE_DAYS

  beforeEach(() => {
    vi.useFakeTimers({ now, toFake: ['Date'] })
  })

  afterEach(() => {
    vi.useRealTimers()
    env.EMAIL_VERIFICATION_GRACE_DAYS = originalGraceDays
  })

  it('blocks login and refresh exactly at the deadline, and allows them 1 ms before', async () => {
    const createdAtOnDeadline = new Date(now.getTime() - computeGracePeriodMs())
    const createdAtBeforeDeadline = new Date(createdAtOnDeadline.getTime() + 1)

    const statuses = [
      (await postLoginAs(buildUnverifiedFields(createdAtOnDeadline))).status,
      (await postRefreshAs(buildUnverifiedFields(createdAtOnDeadline))).status,
      (await postLoginAs(buildUnverifiedFields(createdAtBeforeDeadline))).status,
      (await postRefreshAs(buildUnverifiedFields(createdAtBeforeDeadline))).status,
    ]

    expect(statuses).toEqual([403, 403, 200, 200])
  })

  it('follows a shorter configured grace period', async () => {
    env.EMAIL_VERIFICATION_GRACE_DAYS = 1
    const createdTwoDaysAgo = new Date(now.getTime() - 2 * ONE_DAY_MS)

    const login = await postLoginAs(buildUnverifiedFields(createdTwoDaysAgo))
    const refresh = await postRefreshAs(buildUnverifiedFields(createdTwoDaysAgo))

    const bodies = [
      apiErrorBodySchema.parse(await login.json()),
      apiErrorBodySchema.parse(await refresh.json()),
    ]
    expect(bodies.map((body) => body.code)).toEqual([
      ErrorCode.EMAIL_NOT_VERIFIED,
      ErrorCode.EMAIL_NOT_VERIFIED,
    ])
  })
})

describe('POST /v1/auth/register — multipart guards', () => {
  const UPLOAD_BODY_LIMIT_OVERFLOW_BYTES = 64 * 1024 + 1

  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('returns 413 PAYLOAD_TOO_LARGE when the multipart body exceeds the upload body limit', async () => {
    const oversized = Buffer.alloc(env.UPLOADS_MAX_SIZE_BYTES + UPLOAD_BODY_LIMIT_OVERFLOW_BYTES)

    const response = await apiMultipartRequest('/v1/auth/register', {
      method: 'POST',
      fields: { email: 'user@example.com', password: 'securepassword123' },
      image: { buffer: oversized },
    })

    const body = (await response.json()) as { code: string }
    expect(response.status).toBe(413)
    expect(body.code).toBe('PAYLOAD_TOO_LARGE')
    expect(vi.mocked(db.insert)).not.toHaveBeenCalled()
  })

  it('returns 422 issues in the {path, message, code} shape for multipart bodies', async () => {
    const response = await apiMultipartRequest('/v1/auth/register', {
      method: 'POST',
      fields: { email: 'not-an-email', password: 'securepassword123' },
    })

    const body = (await response.json()) as {
      metadata: { issues: { path: string; message: string; code: string }[] }
    }
    expect(response.status).toBe(422)
    expect(body.metadata.issues[0]).toMatchObject({ path: 'email', code: 'invalid_format' })
    expect(typeof body.metadata.issues[0]?.message).toBe('string')
  })
})

const EXTENSION_CODE = 'e'.repeat(64)

function mockConsumedExtensionCode(userId: string | null): ReturnType<typeof vi.fn> {
  const setSpy = vi.fn(() => ({
    where: vi.fn(() => ({
      returning: vi.fn(() => Promise.resolve(userId === null ? [] : [{ userId }])),
    })),
  }))
  vi.mocked(db.update).mockReturnValueOnce({ set: setSpy } as never)
  return setSpy
}

describe('POST /v1/auth/extension-codes', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('returns 201 with a single-use code and stores only its hash', async () => {
    const token = await generateTestToken(VALID_USER.id)
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(VALID_USER)
    vi.mocked(db.query.accessTokens.findFirst).mockResolvedValueOnce(ACCESS_TOKEN_ENTRY)
    const valuesSpy = vi.fn()
    vi.mocked(db.insert).mockReturnValueOnce({ values: valuesSpy } as never)
    const before = Date.now()

    const response = await apiRequest('/v1/auth/extension-codes', { method: 'POST', token })

    const body = extensionCodeCreateResponseSchema.parse(await response.json())
    expect(response.status).toBe(201)
    expect(vi.mocked(db.insert)).toHaveBeenCalledWith(extensionCodes)
    expect(valuesSpy).toHaveBeenCalledWith({
      userId: VALID_USER.id,
      codeHash: hashSha256Hex(body.code),
      expiresAt: body.expiresAt,
    })
    expect(body.expiresAt.getTime()).toBeGreaterThanOrEqual(
      before + EXTENSION_CODE_TTL_SECONDS * ONE_SECOND_MS - ONE_SECOND_MS,
    )
    expect(body.expiresAt.getTime()).toBeLessThanOrEqual(
      Date.now() + EXTENSION_CODE_TTL_SECONDS * ONE_SECOND_MS,
    )
  })

  it('returns a different code on each call', async () => {
    const token = await generateTestToken(VALID_USER.id)
    vi.mocked(db.query.users.findFirst).mockResolvedValue(VALID_USER)
    vi.mocked(db.query.accessTokens.findFirst).mockResolvedValue(ACCESS_TOKEN_ENTRY)

    const first = await apiRequest('/v1/auth/extension-codes', { method: 'POST', token })
    const second = await apiRequest('/v1/auth/extension-codes', { method: 'POST', token })

    const firstBody = extensionCodeCreateResponseSchema.parse(await first.json())
    const secondBody = extensionCodeCreateResponseSchema.parse(await second.json())
    expect(firstBody.code).not.toBe(secondBody.code)
  })

  it('returns 401 without an access token', async () => {
    const response = await apiRequest('/v1/auth/extension-codes', { method: 'POST' })

    expect(response.status).toBe(401)
    expect(vi.mocked(db.insert)).not.toHaveBeenCalled()
  })
})

describe('POST /v1/auth/extension-codes/exchange', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('returns 200 with a new session of the code owner', async () => {
    const setSpy = mockConsumedExtensionCode(VALID_USER.id)
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(VALID_USER)

    const response = await apiRequest('/v1/auth/extension-codes/exchange', {
      method: 'POST',
      body: { code: EXTENSION_CODE },
    })

    const body = extensionCodeExchangeResponseSchema.parse(await response.json())
    expect(response.status).toBe(200)
    expect(vi.mocked(db.update)).toHaveBeenCalledWith(extensionCodes)
    expect(setSpy).toHaveBeenCalledWith({ usedAt: expect.any(Date) as Date })
    expect(body.user.id).toBe(VALID_USER.id)
    expect(body.refreshToken).toMatch(/^[a-f0-9]{64}$/)
    expect(decodeJwt(body.accessToken).sub).toBe(VALID_USER.id)
  })

  it('returns 400 INVALID_EXTENSION_CODE for an unknown, used or expired code', async () => {
    mockConsumedExtensionCode(null)

    const response = await apiRequest('/v1/auth/extension-codes/exchange', {
      method: 'POST',
      body: { code: EXTENSION_CODE },
    })

    const body = apiErrorBodySchema.parse(await response.json())
    expect(response.status).toBe(400)
    expect(body.code).toBe(ErrorCode.INVALID_EXTENSION_CODE)
    expect(vi.mocked(db.transaction)).not.toHaveBeenCalled()
  })

  it('returns 400 INVALID_EXTENSION_CODE when the account was deleted meanwhile', async () => {
    mockConsumedExtensionCode(VALID_USER.id)
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce({
      ...VALID_USER,
      deletedAt: new Date(),
    })

    const response = await apiRequest('/v1/auth/extension-codes/exchange', {
      method: 'POST',
      body: { code: EXTENSION_CODE },
    })

    const body = apiErrorBodySchema.parse(await response.json())
    expect(response.status).toBe(400)
    expect(body.code).toBe(ErrorCode.INVALID_EXTENSION_CODE)
  })

  it('returns 403 ACCOUNT_BANNED for a banned account, without opening a session', async () => {
    mockConsumedExtensionCode(VALID_USER.id)
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce({
      ...VALID_USER,
      bannedAt: new Date(),
    })

    const response = await apiRequest('/v1/auth/extension-codes/exchange', {
      method: 'POST',
      body: { code: EXTENSION_CODE },
    })

    const body = apiErrorBodySchema.parse(await response.json())
    expect(response.status).toBe(403)
    expect(body.code).toBe(ErrorCode.ACCOUNT_BANNED)
    expect(vi.mocked(db.transaction)).not.toHaveBeenCalled()
  })

  it('returns 422 for a malformed code, without touching the database', async () => {
    const response = await apiRequest('/v1/auth/extension-codes/exchange', {
      method: 'POST',
      body: { code: 'not-a-code' },
    })

    expect(response.status).toBe(422)
    expect(vi.mocked(db.update)).not.toHaveBeenCalled()
  })
})
