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

vi.mock('../../shared/mail/mail.sender.js', () => ({ sendMail: vi.fn() }))

const TEST_REFRESH_TOKEN_HASH = 'a'.repeat(64)

const VALID_USER = {
  id: '00000000-0000-0000-0000-000000000001',
  email: 'user@example.com',
  username: 'testuser',
  firstName: null,
  lastName: null,
  passwordHash: '$2a$04$somevalidhashvalue.thatislong.enoughfortest',
  authProvider: 'email' as const,
  role: 'user' as const,
  avatarImageId: null,
  cgvAcceptedAt: new Date('2024-01-01'),
  isMarketingOptedIn: false,
  isGiftReservedEmailOptedIn: false,
  locale: 'fr' as const,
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

interface EmailVerifyTokenFields {
  emailVerifyTokenHash: string
  emailVerifyTokenExpiresAt: Date
}

interface PasswordResetUpdate {
  passwordResetTokenHash: string
  passwordResetTokenExpiresAt: Date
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

function mockPasswordResetUpdate(): ReturnType<typeof vi.fn> {
  const setSpy = vi.fn().mockReturnValueOnce({ where: vi.fn().mockResolvedValueOnce(undefined) })
  vi.mocked(db.update).mockReturnValueOnce({ set: setSpy } as never)
  return setSpy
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

function expectExpiresInVerifyTtl(expiresAt: Date, before: number): void {
  const verifyTtlMs = env.EMAIL_VERIFY_TOKEN_TTL_HOURS * ONE_HOUR_MS
  expect(expiresAt.getTime() - before).toBeGreaterThanOrEqual(verifyTtlMs)
  expect(expiresAt.getTime() - before).toBeLessThan(verifyTtlMs + ONE_MINUTE_MS)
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

function renderUsersLookup(): ReturnType<PgDialect['sqlToQuery']> {
  const { where } = vi.mocked(db.query.users.findFirst).mock.calls[0]?.[0] as { where: SQL }
  return new PgDialect().sqlToQuery(where)
}

describe('POST /v1/auth/register', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(sendMail).mockResolvedValue(MAIL_SENT)
  })

  function mockRegistrationInserts(): ReturnType<typeof vi.fn> {
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(undefined)
    const valuesSpy = vi.fn().mockReturnValueOnce({
      returning: vi.fn().mockResolvedValueOnce([VALID_USER]),
    })
    vi.mocked(db.insert).mockReturnValueOnce({ values: valuesSpy } as never)
    mockInsertNoReturning()
    return valuesSpy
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
    const valuesSpy = mockRegistrationInserts()

    const response = await postRegister()

    const { activatedAt, userStatus } = valuesSpy.mock.calls[0]?.[0] as {
      activatedAt: unknown
      userStatus: string
    }
    expect(response.status).toBe(201)
    expect(activatedAt).toBeInstanceOf(Date)
    expect(userStatus).toBe('unverified')
  })

  it('sends a French verification email by default, linking the web app with the stored token', async () => {
    const valuesSpy = mockRegistrationInserts()

    const response = await postRegister()

    const mail = await waitForSentMail()
    const emailedToken = readEmailedVerifyToken(mail)
    const { emailVerifyTokenHash } = valuesSpy.mock.calls[0]?.[0] as {
      emailVerifyTokenHash: string
    }
    const verifyUrl = `${WEB_APP_URL}/auth/verify-email#token=${emailedToken}`
    expect(response.status).toBe(201)
    expect(emailedToken).toMatch(UUID_REGEX)
    expect(emailVerifyTokenHash).toBe(hashSha256Hex(emailedToken))
    expect(mail.to).toBe('user@example.com')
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
    const valuesSpy = mockRegistrationInserts()

    const before = Date.now()
    await postRegister()

    const emailedToken = readEmailedVerifyToken(await waitForSentMail())
    const stored = valuesSpy.mock.calls[0]?.[0] as EmailVerifyTokenFields
    expect(stored.emailVerifyTokenHash).toBe(hashSha256Hex(emailedToken))
    expectExpiresInVerifyTtl(stored.emailVerifyTokenExpiresAt, before)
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
    const englishValuesSpy = mockRegistrationInserts()
    await postRegister({ 'Accept-Language': 'en-GB,en;q=0.9,fr;q=0.8' })
    const defaultValuesSpy = mockRegistrationInserts()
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
    expect(vi.mocked(db.insert).mock.calls[1]?.[0]).toBe(accessTokens)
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
  const KEPT_TOKEN_FIELDS = {
    emailVerifyTokenHash: hashSha256Hex(VERIFY_TOKEN),
    emailVerifyTokenExpiresAt: new Date(Date.now() + ONE_HOUR_MS),
  }
  const UNVERIFIED_USER = {
    ...VALID_USER,
    ...KEPT_TOKEN_FIELDS,
    emailVerifiedAt: null,
    userStatus: 'unverified' as const,
  }
  const VERIFIED_USER = { ...VALID_USER, ...KEPT_TOKEN_FIELDS }

  beforeEach(() => {
    vi.clearAllMocks()
  })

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
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(UNVERIFIED_USER)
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
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce({
      ...UNVERIFIED_USER,
      lastActiveAt: new Date('2020-01-01'),
    })
    const { setSpy, whereSpy } = mockEmailVerification([{ id: VALID_USER.id }])

    await postVerifyEmail()

    const stored = setSpy.mock.calls[0]?.[0] as {
      emailVerifiedAt: Date
      lastActiveAt: Date
      userStatus: SQL
    }
    const status = new PgDialect().sqlToQuery(stored.userStatus)
    const where = new PgDialect().sqlToQuery(whereSpy.mock.calls[0]?.[0] as SQL)
    expect(stored.emailVerifiedAt).toBeInstanceOf(Date)
    expect(stored.lastActiveAt).toBe(stored.emailVerifiedAt)
    expect(stored).not.toHaveProperty('emailVerifyTokenHash')
    expect(stored).not.toHaveProperty('emailVerifyTokenExpiresAt')
    expect(status.sql).toContain('"users"."deleted_at" IS NOT NULL')
    expect(status.params).toEqual(['pending_deletion', 'banned', 'invited', 'active'])
    expect(where.sql).toBe('("users"."id" = $1 and "users"."email_verified_at" is null)')
    expect(where.params).toEqual([VALID_USER.id])
  })

  it('answers 200 alreadyVerified on a repeat use of an unexpired link, writing nothing', async () => {
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(VERIFIED_USER)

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
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(UNVERIFIED_USER)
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

  it('looks the account up by the sha256 hash of the submitted token, never the raw token', async () => {
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(undefined)

    await postVerifyEmail()

    const lookup = renderUsersLookup()
    expect(lookup.sql).toContain('"users"."email_verify_token_hash" = $1')
    expect(lookup.params).toEqual([hashSha256Hex(VERIFY_TOKEN)])
  })

  it('returns 400 when the token is unknown or was replaced by a newer resend', async () => {
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(undefined)

    await expectRejectedLink(await postVerifyEmail('00000000-0000-0000-0000-000000000000'))
  })

  it.each([
    ['an unverified', UNVERIFIED_USER],
    ['an already verified', VERIFIED_USER],
  ])('returns 400 when the token of %s account is expired', async (_case, user) => {
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce({
      ...user,
      emailVerifyTokenExpiresAt: new Date(Date.now() - ONE_HOUR_MS),
    })

    await expectRejectedLink(await postVerifyEmail())
  })

  it('returns 400 when the token has no expiry', async () => {
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce({
      ...UNVERIFIED_USER,
      emailVerifyTokenExpiresAt: null,
    })

    await expectRejectedLink(await postVerifyEmail())
  })

  it.each([
    [
      'a deleted',
      {
        ...VERIFIED_USER,
        deletedAt: new Date('2024-02-01'),
        userStatus: 'pending_deletion' as const,
      },
    ],
    [
      'a banned verified',
      { ...VERIFIED_USER, bannedAt: new Date('2024-02-01'), userStatus: 'banned' as const },
    ],
    [
      'a banned unverified',
      { ...UNVERIFIED_USER, bannedAt: new Date('2024-02-01'), userStatus: 'banned' as const },
    ],
  ])('returns 400 for %s account, never exposing its id', async (_case, user) => {
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(user)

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

  function mockVerifyTokenRenewal(renewedRows: unknown[]): {
    setSpy: ReturnType<typeof vi.fn>
    whereSpy: ReturnType<typeof vi.fn>
  } {
    const whereSpy = vi
      .fn()
      .mockReturnValueOnce({ returning: vi.fn().mockResolvedValueOnce(renewedRows) })
    const setSpy = vi.fn().mockReturnValueOnce({ where: whereSpy })
    vi.mocked(db.update).mockReturnValueOnce({ set: setSpy } as never)
    return { setSpy, whereSpy }
  }

  function postResendVerification(
    body: unknown,
    headers: Record<string, string> = {},
  ): Promise<Response> {
    return apiRequest('/v1/auth/resend-verification', { method: 'POST', body, headers })
  }

  it('stores the hash of a fresh token for the full TTL and emails its link in French by default', async () => {
    const { setSpy } = mockVerifyTokenRenewal([{ id: VALID_USER.id }])

    const before = Date.now()
    const response = await postResendVerification({ email: 'User@Example.com' })

    const body = (await response.json()) as { message: string; emailVerifyToken: string }
    const mail = await waitForSentMail()
    const stored = setSpy.mock.calls[0]?.[0] as EmailVerifyTokenFields
    expect(response.status).toBe(200)
    expect(resendVerificationResponseSchema.parse(body)).toEqual(GENERIC_BODY)
    expect(body.emailVerifyToken).toMatch(UUID_REGEX)
    expect(stored.emailVerifyTokenHash).toBe(hashSha256Hex(body.emailVerifyToken))
    expectExpiresInVerifyTtl(stored.emailVerifyTokenExpiresAt, before)
    expect(mail.to).toBe('user@example.com')
    expect(mail.subject).toBe('Confirmez votre adresse e-mail')
    expect(mail.html).toContain(
      `href="${WEB_APP_URL}/auth/verify-email#token=${body.emailVerifyToken}"`,
    )
  })

  it('sends the email in the language of the request', async () => {
    mockVerifyTokenRenewal([{ id: VALID_USER.id }])

    await postResendVerification(
      { email: 'user@example.com' },
      { 'Accept-Language': 'en-US,en;q=0.9' },
    )

    const mail = await waitForSentMail()
    expect(mail.subject).toBe('Confirm your email address')
    expect(mail.text).toContain('This link is valid for 24 hours.')
  })

  it('renews in one statement guarded on an active unverified account outside the 60 s cooldown', async () => {
    const { whereSpy } = mockVerifyTokenRenewal([{ id: VALID_USER.id }])

    const before = Date.now()
    await postResendVerification({ email: 'user@example.com' })

    const where = new PgDialect().sqlToQuery(whereSpy.mock.calls[0]?.[0] as SQL)
    const [email, issuedBeforeThreshold] = where.params as [string, string]
    const verifyTtlMs = env.EMAIL_VERIFY_TOKEN_TTL_HOURS * ONE_HOUR_MS
    const thresholdOffsetMs = new Date(issuedBeforeThreshold).getTime() - before
    expect(where.sql).toBe(
      '("users"."email" = $1 and "users"."email_verified_at" is null and "users"."deleted_at" is null ' +
        'and "users"."banned_at" is null and ("users"."email_verify_token_expires_at" is null ' +
        'or "users"."email_verify_token_expires_at" < $2))',
    )
    expect(email).toBe('user@example.com')
    expect(thresholdOffsetMs).toBeGreaterThanOrEqual(verifyTtlMs - RESEND_COOLDOWN_MS)
    expect(thresholdOffsetMs).toBeLessThan(verifyTtlMs - RESEND_COOLDOWN_MS + ONE_MINUTE_MS)
    expect(db.query.users.findFirst).not.toHaveBeenCalled()
  })

  it('answers the same body without token nor email when no account is renewed (unknown, verified, banned, deleted, cooldown)', async () => {
    mockVerifyTokenRenewal([])

    const response = await postResendVerification({ email: 'unknown@example.com' })

    await flushBackgroundWork()
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual(GENERIC_BODY)
    expect(db.update).toHaveBeenCalledOnce()
    expect(sendMail).not.toHaveBeenCalled()
  })

  it('answers the same in production whether or not a link is sent, never echoing the token', async () => {
    const originalEnv = env.NODE_ENV
    env.NODE_ENV = NodeEnvs.PRODUCTION
    const readLogs = spyOnAllLogLevels()
    try {
      const { setSpy } = mockVerifyTokenRenewal([{ id: VALID_USER.id }])
      const renewed = await postResendVerification({ email: 'user@example.com' })
      mockVerifyTokenRenewal([])
      const skipped = await postResendVerification({ email: 'unknown@example.com' })

      const emailedToken = readEmailedVerifyToken(await waitForSentMail())
      const stored = setSpy.mock.calls[0]?.[0] as EmailVerifyTokenFields
      expect(renewed.status).toBe(skipped.status)
      expect(await renewed.json()).toEqual(GENERIC_BODY)
      expect(await skipped.json()).toEqual(GENERIC_BODY)
      expect(stored.emailVerifyTokenHash).toBe(hashSha256Hex(emailedToken))
      expect(readLogs()).not.toContain(emailedToken)
      expect(readLogs()).not.toContain('user@example.com')
    } finally {
      env.NODE_ENV = originalEnv
    }
  })

  it('still answers 200 when storing the token fails, sending no link and logging no detail', async () => {
    vi.mocked(db.update).mockReturnValueOnce({
      set: vi.fn().mockReturnValueOnce({
        where: vi.fn().mockReturnValueOnce({
          returning: vi.fn().mockRejectedValueOnce(new Error('connection lost')),
        }),
      }),
    } as never)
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
    const { setSpy } = mockVerifyTokenRenewal([{ id: VALID_USER.id }])
    const resendBody = (await (
      await postResendVerification({ email: 'user@example.com' })
    ).json()) as { emailVerifyToken: string }
    const { emailVerifyTokenHash: storedHash } = setSpy.mock.calls[0]?.[0] as EmailVerifyTokenFields

    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(undefined)
    const previousAttempt = await apiRequest('/v1/auth/verify-email', {
      method: 'POST',
      body: { token: previousToken },
    })
    const previousLookup = renderUsersLookup()

    expect(previousAttempt.status).toBe(400)
    expect(previousLookup.params).toEqual([hashSha256Hex(previousToken)])
    expect(previousLookup.params).not.toEqual([storedHash])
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
      expect(db.update).not.toHaveBeenCalled()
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
    const setSpy = mockPasswordResetUpdate()

    const before = Date.now()
    const response = await postForgotPassword('user@example.com')

    const body = (await response.json()) as { passwordResetToken: string }
    const mail = await waitForSentMail()
    const resetUrl = `${WEB_APP_URL}/auth/reset-password#token=${body.passwordResetToken}`
    const stored = setSpy.mock.calls[0]?.[0] as PasswordResetUpdate
    expect(mail.to).toBe('user@example.com')
    expect(mail.subject).toBe('Réinitialisez votre mot de passe Keimêlion')
    expect(mail.html).toContain(`href="${resetUrl}"`)
    expect(mail.text).toContain(`Choisir un nouveau mot de passe :\n${resetUrl}`)
    expect(mail.text).toContain("Ce lien est valable 1 heure et ne fonctionne qu'une seule fois.")
    expect(mail.text).toContain('vous pourrez en demander un nouveau avec « Mot de passe oublié »')
    expect(stored.passwordResetTokenHash).toBe(hashSha256Hex(body.passwordResetToken))
    expect(stored.passwordResetTokenExpiresAt.getTime() - before).toBeGreaterThanOrEqual(
      ONE_HOUR_MS,
    )
    expect(stored.passwordResetTokenExpiresAt.getTime() - before).toBeLessThan(
      ONE_HOUR_MS + ONE_MINUTE_MS,
    )
  })

  it('sends the reset email in the language of the request', async () => {
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(VALID_USER)
    mockPasswordResetUpdate()

    await postForgotPassword('user@example.com', { 'Accept-Language': 'en' })

    const mail = await waitForSentMail()
    expect(mail.subject).toBe('Reset your Keimêlion password')
    expect(mail.text).toContain('This link is valid for 1 hour and can only be used once.')
  })

  it.each(['moderator', 'admin'] as const)(
    'links a %s to the Backoffice reset-password page',
    async (role) => {
      vi.mocked(db.query.users.findFirst).mockResolvedValueOnce({ ...VALID_USER, role })
      mockPasswordResetUpdate()

      const response = await postForgotPassword('user@example.com')

      const body = (await response.json()) as { passwordResetToken: string }
      const mail = await waitForSentMail()
      expect(mail.html).toContain(
        `href="${BACKOFFICE_URL}/reset-password?token=${body.passwordResetToken}"`,
      )
      expect(mail.text).not.toContain(WEB_APP_URL)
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
    expect(db.update).not.toHaveBeenCalled()
  })

  it('answers the same in production whether or not the account exists', async () => {
    const originalEnv = env.NODE_ENV
    env.NODE_ENV = NodeEnvs.PRODUCTION
    try {
      vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(VALID_USER)
      mockPasswordResetUpdate()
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
      const setSpy = mockPasswordResetUpdate()
      vi.mocked(sendMail).mockResolvedValueOnce({ isSuccess: false, reason: 'provider_error' })

      const response = await postForgotPassword('user@example.com')

      const emailedToken = /#token=([a-f0-9]+)/.exec((await waitForSentMail()).text)?.[1] ?? ''
      await vi.waitFor(() => {
        expect(logger.warn).toHaveBeenCalledWith({
          event: 'auth_password_reset_email_failed',
          reason: 'provider_error',
        })
      })
      const stored = setSpy.mock.calls[0]?.[0] as PasswordResetUpdate
      expect(response.status).toBe(200)
      expect(stored.passwordResetTokenHash).toBe(hashSha256Hex(emailedToken))
      expect(readLogs()).not.toContain(emailedToken)
      expect(readLogs()).not.toContain('user@example.com')
    } finally {
      env.NODE_ENV = originalEnv
    }
  })

  it('still answers 200 when storing the token fails, and sends no link', async () => {
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(VALID_USER)
    vi.mocked(db.update).mockReturnValueOnce({
      set: vi.fn().mockReturnValueOnce({
        where: vi.fn().mockRejectedValueOnce(new Error('connection lost')),
      }),
    } as never)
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
    vi.mocked(db.update).mockReturnValueOnce({
      set: vi.fn().mockReturnValueOnce({
        where: vi.fn().mockResolvedValueOnce(undefined),
      }),
    } as never)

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
    vi.mocked(db.update).mockReturnValueOnce({
      set: vi.fn().mockReturnValueOnce({
        where: vi.fn().mockResolvedValueOnce(undefined),
      }),
    } as never)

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

  it('returns 200 silently for an OAuth user with no password', async () => {
    const oauthUser = { ...VALID_USER, passwordHash: null }
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(oauthUser)

    const response = await apiRequest('/v1/auth/forgot-password', {
      method: 'POST',
      body: { email: 'user@example.com' },
    })

    expect(response.status).toBe(200)
    expect(vi.mocked(db.update)).not.toHaveBeenCalled()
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
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('returns 200 and resets password when token is valid', async () => {
    const userWithResetToken = {
      ...VALID_USER,
      passwordResetTokenHash: 'some-hash',
      passwordResetTokenExpiresAt: new Date(Date.now() + 30 * 60 * 1000),
    }
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(userWithResetToken)
    vi.mocked(db.update).mockReturnValue({
      set: vi.fn().mockReturnValue({
        where: vi.fn().mockResolvedValue(undefined),
      }),
    } as never)
    vi.mocked(db.delete).mockReturnValue({
      where: vi.fn().mockResolvedValue(undefined),
    } as never)

    const response = await apiRequest('/v1/auth/reset-password', {
      method: 'POST',
      body: {
        passwordResetToken: 'valid-raw-token-64-chars-long-at-least-to-pass',
        password: 'newpassword123',
      },
    })

    const body = resetPasswordResponseSchema.parse(await response.json())
    expect(response.status).toBe(200)
    expect(body.message).toBe('Password reset successfully')
  })

  function mockResetPasswordWrites(): ReturnType<typeof vi.fn> {
    const setSpy = vi.fn().mockReturnValue({ where: vi.fn().mockResolvedValue(undefined) })
    vi.mocked(db.update).mockReturnValue({ set: setSpy } as never)
    vi.mocked(db.delete).mockReturnValue({ where: vi.fn().mockResolvedValue(undefined) } as never)
    return setSpy
  }

  function postResetPassword(): Promise<Response> {
    return apiRequest('/v1/auth/reset-password', {
      method: 'POST',
      body: {
        passwordResetToken: 'valid-raw-token-64-chars-long-at-least-to-pass',
        password: 'newpassword123',
      },
    })
  }

  it('cancels a pending email change and signs the user out everywhere, in the transaction that stores the password', async () => {
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce({
      ...VALID_USER,
      passwordResetTokenHash: 'some-hash',
      passwordResetTokenExpiresAt: new Date(Date.now() + 30 * 60 * 1000),
    })
    const tx = {
      update: vi.fn(() => ({ set: vi.fn(() => ({ where: vi.fn(() => Promise.resolve()) })) })),
      delete: vi.fn(() => ({ where: vi.fn(() => Promise.resolve()) })),
    }
    vi.mocked(db.transaction).mockImplementationOnce((callback) => callback(tx as never))

    const response = await postResetPassword()

    expect(response.status).toBe(200)
    expect(tx.update).toHaveBeenCalledOnce()
    expect(tx.delete).toHaveBeenCalledTimes(4)
    expect(tx.delete).toHaveBeenCalledWith(emailChangeRequests)
    expect(tx.delete).toHaveBeenCalledWith(accessTokens)
    expect(tx.delete).toHaveBeenCalledWith(refreshTokens)
    expect(tx.delete).toHaveBeenCalledWith(extensionCodes)
  })

  it('activates a pending staff account on its first password, as an activity, keeping a concurrent ban', async () => {
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce({
      ...VALID_USER,
      role: 'moderator' as const,
      activatedAt: null,
      userStatus: 'invited' as const,
      lastActiveAt: null,
      createdAt: new Date(),
      passwordResetTokenHash: 'some-hash',
      passwordResetTokenExpiresAt: new Date(Date.now() + 30 * 60 * 1000),
    })
    const setSpy = mockResetPasswordWrites()

    const response = await postResetPassword()

    const stored = setSpy.mock.calls[0]?.[0] as {
      activatedAt: SQL
      lastActiveAt: Date
      userStatus: SQL
      passwordResetTokenHash: string | null
    }
    const dialect = new PgDialect()
    const status = dialect.sqlToQuery(stored.userStatus)
    expect(response.status).toBe(200)
    expect(stored.passwordResetTokenHash).toBeNull()
    expect(stored.lastActiveAt).toBeInstanceOf(Date)
    expect(status.sql).toContain('"users"."banned_at" IS NOT NULL')
    expect(status.params).toEqual(['pending_deletion', 'banned', 'unverified', 'active'])
  })

  it('keeps the first activation date of an already activated account', async () => {
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce({
      ...VALID_USER,
      activatedAt: new Date('2024-01-01'),
      passwordResetTokenHash: 'some-hash',
      passwordResetTokenExpiresAt: new Date(Date.now() + 30 * 60 * 1000),
    })
    const setSpy = mockResetPasswordWrites()

    await postResetPassword()

    const stored = setSpy.mock.calls[0]?.[0] as { activatedAt: SQL }
    expect(new PgDialect().sqlToQuery(stored.activatedAt).sql).toBe(
      'COALESCE("users"."activated_at", $1::timestamptz)',
    )
  })

  it('returns 400 when token does not match any user', async () => {
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(undefined)

    const response = await apiRequest('/v1/auth/reset-password', {
      method: 'POST',
      body: { passwordResetToken: 'invalid-token', password: 'newpassword123' },
    })

    expect(response.status).toBe(400)
  })

  it('returns 400 when token is expired', async () => {
    const userWithExpiredToken = {
      ...VALID_USER,
      passwordResetTokenHash: 'some-hash',
      passwordResetTokenExpiresAt: new Date(Date.now() - 60 * 60 * 1000),
    }
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(userWithExpiredToken)

    const response = await apiRequest('/v1/auth/reset-password', {
      method: 'POST',
      body: { passwordResetToken: 'expired-token', password: 'newpassword123' },
    })

    expect(response.status).toBe(400)
  })

  it('returns 400 when user has no reset token set', async () => {
    const userWithNoToken = {
      ...VALID_USER,
      passwordResetTokenHash: null,
      passwordResetTokenExpiresAt: null,
    }
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(userWithNoToken)

    const response = await apiRequest('/v1/auth/reset-password', {
      method: 'POST',
      body: { passwordResetToken: 'some-token', password: 'newpassword123' },
    })

    expect(response.status).toBe(400)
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
