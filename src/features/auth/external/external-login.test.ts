import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { exportJWK, generateKeyPair, SignJWT } from 'jose'
import type { CryptoKey, JWK } from 'jose'
import type { SQL } from 'drizzle-orm'
import { ErrorCode } from '@keimelion/sdk/enums'
import {
  externalAccountNotFoundMetadataSchema,
  externalLoginResponseSchema,
} from '@keimelion/sdk/schemas'
import { env } from '../../../config/env.js'
import { db } from '../../../db/client.js'
import { accessTokens } from '../../../db/entities/access-tokens/access-tokens.schema.js'
import { emailChangeRequests } from '../../../db/entities/email-change-requests/email-change-requests.schema.js'
import { extensionCodes } from '../../../db/entities/extension-codes/extension-codes.schema.js'
import { externalAccounts } from '../../../db/entities/external-accounts/external-accounts.schema.js'
import { refreshTokens } from '../../../db/entities/refresh-tokens/refresh-tokens.schema.js'
import { userTokens } from '../../../db/entities/user-tokens/user-tokens.schema.js'
import type { User } from '../../../db/entities/users/users.schema.js'
import { sendMail } from '../../../shared/mail/mail.sender.js'
import { apiRequest } from '../../../shared/test/api-request.js'
import { makeAdminUser } from '../../../shared/test/fixtures/users.js'
import { renderSql } from '../../../shared/test/render-sql.js'
import { logger } from '../../../shared/utils/logger.js'
import { downloadPublicImage } from '../../../shared/utils/public-image.js'
import { signJwt, verifyJwt } from '../jwt.service.js'
import { processOptionalImage } from '../../uploads/images.service.js'
import type * as ImagesService from '../../uploads/images.service.js'

vi.mock('../../../shared/mail/mail.sender.js', () => ({ sendMail: vi.fn() }))
vi.mock('../../../shared/utils/public-image.js', () => ({ downloadPublicImage: vi.fn() }))
vi.mock('../../uploads/images.service.js', async (importOriginal) => ({
  ...(await importOriginal<typeof ImagesService>()),
  processOptionalImage: vi.fn(),
}))

const TOKEN_URL = 'https://oauth2.googleapis.com/token'
const KEYS_URL = 'https://www.googleapis.com/oauth2/v3/certs'
const KEY_ID = 'google-key-1'
const GOOGLE_ID = '10769150350006150715113082367'
const PICTURE_URL = 'https://lh3.googleusercontent.com/a/picture=s96-c'
const LOGIN_INPUT = { code: '4/0Ab_code', codeVerifier: 'v'.repeat(43), acceptsTerms: true }

const GOOGLE_USER = makeAdminUser({
  id: '00000000-0000-0000-0000-000000000042',
  email: 'zoe@gmail.com',
  username: 'Zoé',
  passwordHash: null,
  authProvider: 'google',
  role: 'user',
})

const GOOGLE_CLAIMS = {
  sub: GOOGLE_ID,
  email: 'Zoe@Gmail.com',
  email_verified: true,
  name: 'Zoé Martin',
  given_name: 'Zoé',
  family_name: 'Martin',
}

const googleTokenEndpoint = vi.fn<(body: URLSearchParams) => Response | Promise<Response>>()
let googleKey: CryptoKey
let googleJwk: JWK

function signIdToken(
  claims: Record<string, unknown> = {},
  { issuer = 'https://accounts.google.com', audience = 'google-client-id', key = googleKey } = {},
): Promise<string> {
  return new SignJWT({ ...GOOGLE_CLAIMS, ...claims })
    .setProtectedHeader({ alg: 'RS256', kid: KEY_ID })
    .setIssuer(issuer)
    .setAudience(audience)
    .setIssuedAt()
    .setExpirationTime('1h')
    .sign(key)
}

function mockIdToken(idToken: string): void {
  googleTokenEndpoint.mockResolvedValue(Response.json({ id_token: idToken }))
}

async function mockGoogleAccount(claims: Record<string, unknown> = {}): Promise<void> {
  mockIdToken(await signIdToken(claims))
}

function postExternalLogin(body: unknown = LOGIN_INPUT, provider = 'google'): Promise<Response> {
  return apiRequest(`/v1/auth/oauth/${provider}`, {
    method: 'POST',
    body,
    headers: { 'Accept-Language': 'en' },
  })
}

function mockStoredAccount(overrides: Partial<User> = {}): void {
  vi.mocked(db.query.externalAccounts.findFirst).mockResolvedValueOnce({
    user: { ...GOOGLE_USER, ...overrides, avatarImage: null },
  } as never)
}

function mockAccountInsert(): ReturnType<typeof vi.fn> {
  const valuesSpy = vi.fn().mockReturnValue({ returning: vi.fn().mockResolvedValue([GOOGLE_USER]) })
  vi.mocked(db.insert).mockReturnValueOnce({ values: valuesSpy } as never)
  return valuesSpy
}

function mockExternalAccountInsert(): ReturnType<typeof vi.fn> {
  const valuesSpy = vi.fn().mockResolvedValue([])
  vi.mocked(db.insert).mockReturnValueOnce({ values: valuesSpy } as never)
  return valuesSpy
}

function mockAccountRefusedBy(constraintName: string): ReturnType<typeof vi.fn> {
  const valuesSpy = vi.fn().mockReturnValue({
    returning: vi.fn().mockRejectedValue(
      Object.assign(new Error('duplicate key'), {
        code: '23505',
        constraint_name: constraintName,
      }),
    ),
  })
  vi.mocked(db.insert).mockReturnValueOnce({ values: valuesSpy } as never)
  return valuesSpy
}

function readInsertedUsername(valuesSpy: ReturnType<typeof vi.fn>): string | null {
  return (valuesSpy.mock.calls[0]?.[0] as { username: string | null }).username
}

async function expectError(response: Response, status: number, code: ErrorCode): Promise<void> {
  expect(await response.json()).toMatchObject({ code })
  expect(response.status).toBe(status)
}

describe('POST /v1/auth/oauth/:provider', () => {
  beforeAll(async () => {
    const { privateKey, publicKey } = await generateKeyPair('RS256')
    googleKey = privateKey
    googleJwk = { ...(await exportJWK(publicKey)), kid: KEY_ID, alg: 'RS256' }
  })

  beforeEach(() => {
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      if (url === KEYS_URL) return Response.json({ keys: [googleJwk] })
      if (url === TOKEN_URL) return googleTokenEndpoint(init.body as URLSearchParams)
      throw new Error(`unexpected request to ${url}`)
    })
    vi.mocked(downloadPublicImage).mockResolvedValue(null)
    vi.mocked(processOptionalImage).mockResolvedValue({ image: null })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('trades the code at Google with the PKCE verifier and the callback page of the web app', async () => {
    await mockGoogleAccount()
    mockStoredAccount()

    await postExternalLogin()

    expect(Object.fromEntries(googleTokenEndpoint.mock.calls[0]?.[0] ?? [])).toEqual({
      grant_type: 'authorization_code',
      code: LOGIN_INPUT.code,
      code_verifier: LOGIN_INPUT.codeVerifier,
      client_id: 'google-client-id',
      client_secret: 'google-client-secret',
      redirect_uri: 'https://app.keimelion.test/auth/google/callback',
    })
  })

  describe('first sign-in', () => {
    it('creates a verified account without password, named after the first name only', async () => {
      await mockGoogleAccount()
      const valuesSpy = mockAccountInsert()
      const externalAccountValuesSpy = mockExternalAccountInsert()

      const response = await postExternalLogin()

      const body = externalLoginResponseSchema.parse(await response.json())
      expect(response.status).toBe(200)
      expect(body.isNewAccount).toBe(true)
      expect(body.user).toMatchObject({ email: 'zoe@gmail.com', authProvider: 'google' })
      expect(body.accessToken).not.toBe('')
      expect(body.refreshToken).not.toBe('')
      expect(valuesSpy).toHaveBeenCalledExactlyOnceWith({
        email: 'zoe@gmail.com',
        username: 'Zoé',
        locale: 'en',
        authProvider: 'google',
        cgvAcceptedAt: expect.any(Date) as Date,
        emailVerifiedAt: expect.any(Date) as Date,
        activatedAt: expect.any(Date) as Date,
        userStatus: 'active',
      })
      expect(vi.mocked(db.insert).mock.calls[1]?.[0]).toBe(externalAccounts)
      expect(externalAccountValuesSpy).toHaveBeenCalledExactlyOnceWith({
        userId: GOOGLE_USER.id,
        provider: 'google',
        providerAccountId: GOOGLE_ID,
      })
    })

    it('commits the account and its session together', async () => {
      await mockGoogleAccount()
      vi.mocked(db.transaction).mockRejectedValueOnce(new Error('connection lost'))

      const response = await postExternalLogin()

      expect(response.status).toBe(500)
      expect(db.transaction).toHaveBeenCalledOnce()
    })

    it('refuses an email another account took since the lookup', async () => {
      await mockGoogleAccount()
      mockAccountRefusedBy('users_email_lower_unique')

      const response = await postExternalLogin()

      await expectError(response, 409, ErrorCode.OAUTH_EMAIL_TAKEN)
      expect(db.update).not.toHaveBeenCalled()
    })

    it('adds digits to a username already taken, then goes without one', async () => {
      await mockGoogleAccount()
      const attempts = [
        mockAccountRefusedBy('users_username_unique'),
        mockAccountRefusedBy('users_username_unique'),
        mockAccountInsert(),
      ]

      const response = await postExternalLogin()

      expect(response.status).toBe(200)
      expect(attempts.map(readInsertedUsername)).toEqual([
        'Zoé',
        expect.stringMatching(/^Zoé\d{4}$/),
        null,
      ])
    })

    it.each([false, 'false', undefined])(
      'refuses an email Google has not verified (email_verified: %j)',
      async (emailVerified) => {
        await mockGoogleAccount({ email_verified: emailVerified })

        const response = await postExternalLogin()

        await expectError(response, 403, ErrorCode.OAUTH_EMAIL_NOT_VERIFIED)
        expect(db.insert).not.toHaveBeenCalled()
      },
    )

    it('imports the Google picture in a size fit for the profile page', async () => {
      const picture = Buffer.from('picture')
      const image = {
        id: '00000000-0000-0000-0000-00000000e002',
        hash: 'f'.repeat(64),
        fileKey: 'ff/ff/' + 'f'.repeat(64),
        mime: 'image/png',
        sizeBytes: 7,
        width: 400,
        height: 400,
        uploadedBy: GOOGLE_USER.id,
        createdAt: new Date('2026-12-30'),
        updatedAt: new Date('2026-12-30'),
      }
      await mockGoogleAccount({ picture: PICTURE_URL })
      mockAccountInsert()
      vi.mocked(downloadPublicImage).mockResolvedValue(picture)
      vi.mocked(processOptionalImage).mockResolvedValue({ image })
      const returning = vi.fn().mockResolvedValue([{ ...GOOGLE_USER, avatarImageId: image.id }])
      const setSpy = vi.fn().mockReturnValue({ where: vi.fn().mockReturnValue({ returning }) })
      vi.mocked(db.update).mockReturnValue({ set: setSpy } as never)

      const response = await postExternalLogin()

      const body = externalLoginResponseSchema.parse(await response.json())
      const requestedUrl = vi.mocked(downloadPublicImage).mock.calls[0]?.[0]
      expect(requestedUrl?.href).toBe('https://lh3.googleusercontent.com/a/picture=s400-c')
      expect(processOptionalImage).toHaveBeenCalledWith(picture, GOOGLE_USER.id)
      expect(setSpy).toHaveBeenLastCalledWith({ avatarImageId: image.id })
      expect(body.user.avatar?.id).toBe(image.id)
    })

    it.each([
      [
        'is unreadable',
        () =>
          vi
            .mocked(processOptionalImage)
            .mockResolvedValue({ errorCode: ErrorCode.INVALID_IMAGE_TYPE }),
      ],
      [
        'cannot be stored',
        () => vi.mocked(processOptionalImage).mockRejectedValue(new Error('disk full')),
      ],
    ])('still signs in when the picture %s', async (_reason, breakImport) => {
      vi.spyOn(logger, 'warn').mockImplementation(() => undefined)
      await mockGoogleAccount({ picture: PICTURE_URL })
      mockAccountInsert()
      breakImport()

      const response = await postExternalLogin()

      const body = externalLoginResponseSchema.parse(await response.json())
      expect(response.status).toBe(200)
      expect(body.user.avatar).toBeNull()
    })
  })

  describe('first sign-in from a page that does not show the terms', () => {
    const inputWithoutTerms = { ...LOGIN_INPUT, acceptsTerms: false }

    async function requestSignUpToken(claims: Record<string, unknown> = {}): Promise<string> {
      await mockGoogleAccount(claims)
      vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(undefined)
      const response = await postExternalLogin(inputWithoutTerms)
      const { metadata } = (await response.json()) as { metadata: unknown }
      return externalAccountNotFoundMetadataSchema.parse(metadata).signUpToken
    }

    function postSignUp(signUpToken: string): Promise<Response> {
      return apiRequest('/v1/auth/oauth/google/sign-up', {
        method: 'POST',
        body: { signUpToken },
        headers: { 'Accept-Language': 'en' },
      })
    }

    it('creates nothing and hands out what it takes to confirm', async () => {
      await mockGoogleAccount()
      vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(undefined)

      const response = await postExternalLogin(inputWithoutTerms)

      expect(response.status).toBe(404)
      expect(await response.json()).toMatchObject({
        code: ErrorCode.OAUTH_ACCOUNT_NOT_FOUND,
        metadata: { email: 'zoe@gmail.com', signUpToken: expect.any(String) as string },
      })
      expect(db.insert).not.toHaveBeenCalled()
    })

    it('creates the confirmed account without asking Google again', async () => {
      const signUpToken = await requestSignUpToken({ picture: PICTURE_URL })
      googleTokenEndpoint.mockClear()
      const accountSpy = mockAccountInsert()
      const externalAccountSpy = mockExternalAccountInsert()

      const response = await postSignUp(signUpToken)

      const body = externalLoginResponseSchema.parse(await response.json())
      expect(response.status).toBe(200)
      expect(body).toMatchObject({ isNewAccount: true, user: { linkedProviders: ['google'] } })
      expect(accountSpy.mock.calls[0]?.[0]).toMatchObject({
        email: 'zoe@gmail.com',
        username: 'Zoé',
        locale: 'en',
      })
      expect(externalAccountSpy.mock.calls[0]?.[0]).toMatchObject({ providerAccountId: GOOGLE_ID })
      expect(downloadPublicImage).toHaveBeenCalledOnce()
      expect(googleTokenEndpoint).not.toHaveBeenCalled()
    })

    it('never opens an account that took the email since', async () => {
      const signUpToken = await requestSignUpToken()
      mockAccountRefusedBy('users_email_lower_unique')

      const response = await postSignUp(signUpToken)

      await expectError(response, 409, ErrorCode.OAUTH_EMAIL_TAKEN)
    })

    it('refuses an expired token', async () => {
      const signUpToken = await requestSignUpToken()
      vi.useFakeTimers({ now: Date.now() + 11 * 60_000, toFake: ['Date'] })

      const response = await postSignUp(signUpToken)
      vi.useRealTimers()

      await expectError(response, 400, ErrorCode.INVALID_OAUTH_CODE)
    })

    it('never mixes up a sign-up token and a session token', async () => {
      const signUpToken = await requestSignUpToken()
      const session = await signJwt(GOOGLE_USER.id, 'user')

      await expectError(await postSignUp(session.token), 400, ErrorCode.INVALID_OAUTH_CODE)
      expect(await verifyJwt(signUpToken)).toBeNull()
      expect(db.insert).not.toHaveBeenCalled()
    })

    it('says nothing about an email Google has not verified', async () => {
      await mockGoogleAccount({ email_verified: false })

      const response = await postExternalLogin(inputWithoutTerms)

      await expectError(response, 403, ErrorCode.OAUTH_EMAIL_NOT_VERIFIED)
      expect(db.query.users.findFirst).not.toHaveBeenCalled()
    })
  })

  describe('email of an existing account', () => {
    const OWNER = makeAdminUser({
      id: '00000000-0000-0000-0000-000000000043',
      email: 'zoe@gmail.com',
      username: 'Zoé M',
      role: 'user',
    })

    function mockEmailOwner(overrides: Partial<User> = {}): User {
      const owner = { ...OWNER, ...overrides }
      vi.mocked(db.query.users.findFirst).mockResolvedValueOnce({
        ...owner,
        avatarImage: null,
      } as never)
      const chain = { from: vi.fn(), where: vi.fn(), for: vi.fn().mockResolvedValue([owner]) }
      chain.from.mockReturnValue(chain)
      chain.where.mockReturnValue(chain)
      vi.mocked(db.select).mockReturnValueOnce(chain as never)
      return owner
    }

    function mockLinkInsert(rows: { userId: string }[]): ReturnType<typeof vi.fn> {
      const returning = vi.fn().mockResolvedValue(rows)
      const valuesSpy = vi
        .fn()
        .mockReturnValue({ onConflictDoNothing: vi.fn().mockReturnValue({ returning }) })
      vi.mocked(db.insert).mockReturnValueOnce({ values: valuesSpy } as never)
      return valuesSpy
    }

    beforeEach(() => {
      vi.mocked(sendMail).mockResolvedValue({ isSuccess: true, messageId: 'mail-1' })
    })

    it.each([true, false])(
      'links Google to a verified account and keeps its password (acceptsTerms: %j)',
      async (acceptsTerms) => {
        await mockGoogleAccount({ picture: PICTURE_URL })
        mockEmailOwner()
        const valuesSpy = mockLinkInsert([{ userId: OWNER.id }])

        const response = await postExternalLogin({ ...LOGIN_INPUT, acceptsTerms })

        const body = externalLoginResponseSchema.parse(await response.json())
        expect(response.status).toBe(200)
        expect(body).toMatchObject({
          isNewAccount: false,
          isNewlyLinked: true,
          isPasswordRemoved: false,
          user: { id: OWNER.id, username: 'Zoé M', locale: 'fr', hasPassword: true },
        })
        expect(valuesSpy).toHaveBeenCalledExactlyOnceWith({
          userId: OWNER.id,
          provider: 'google',
          providerAccountId: GOOGLE_ID,
        })
        expect(db.delete).not.toHaveBeenCalled()
        expect(downloadPublicImage).not.toHaveBeenCalled()
        await vi.waitFor(() => {
          expect(sendMail).toHaveBeenCalledOnce()
        })
        expect(vi.mocked(sendMail).mock.calls[0]?.[0]).toMatchObject({
          to: OWNER.email,
          subject: 'Google a été ajouté à votre compte',
          text: expect.stringContaining('Bonjour Zoé M,') as string,
        })
      },
    )

    it('removes every former way in of an account whose email was never verified', async () => {
      await mockGoogleAccount()
      const owner = mockEmailOwner({ emailVerifiedAt: null, createdAt: new Date('2020-01-01') })
      mockLinkInsert([{ userId: OWNER.id }])
      const claimedUser = { ...owner, passwordHash: null, emailVerifiedAt: new Date() }
      const setSpy = vi.fn().mockReturnValue({
        where: vi.fn().mockReturnValue({ returning: vi.fn().mockResolvedValue([claimedUser]) }),
      })
      vi.mocked(db.update).mockReturnValueOnce({ set: setSpy } as never)

      const response = await postExternalLogin()

      const body = externalLoginResponseSchema.parse(await response.json())
      expect(body).toMatchObject({
        isNewlyLinked: true,
        isPasswordRemoved: true,
        user: { hasPassword: false },
      })
      expect(body.user.emailVerifiedAt).not.toBeNull()
      expect(setSpy.mock.calls[0]?.[0]).toMatchObject({
        passwordHash: null,
        emailVerifiedAt: expect.any(Date) as Date,
      })
      expect(vi.mocked(db.delete).mock.calls.map(([table]) => table)).toEqual([
        emailChangeRequests,
        userTokens,
        externalAccounts,
        accessTokens,
        refreshTokens,
        extensionCodes,
      ])
      await vi.waitFor(() => {
        expect(vi.mocked(sendMail).mock.calls[0]?.[0].subject).toBe(
          'Google a été ajouté, et votre ancien mot de passe retiré',
        )
      })
    })

    it('links a Google Workspace address', async () => {
      await mockGoogleAccount({ email: 'zoe@studio.example', hd: 'studio.example' })
      mockEmailOwner({ email: 'zoe@studio.example' })
      mockLinkInsert([{ userId: OWNER.id }])

      const response = await postExternalLogin()

      expect(response.status).toBe(200)
    })

    it.each(['zoe@outlook.com', 'zoe@notgmail.com', 'zoe@gmail.com.example.org'])(
      'never links %s, an address Google does not run',
      async (email) => {
        await mockGoogleAccount({ email })
        mockEmailOwner({ email })

        const response = await postExternalLogin()

        await expectError(response, 409, ErrorCode.OAUTH_EMAIL_TAKEN)
        expect(db.transaction).not.toHaveBeenCalled()
      },
    )

    it.each([
      ['a banned account', { bannedAt: new Date() }, 403, ErrorCode.ACCOUNT_BANNED],
      ['a deleted account', { deletedAt: new Date() }, 401, ErrorCode.UNAUTHORIZED],
    ])('changes nothing on %s', async (_account, overrides, status, code) => {
      await mockGoogleAccount()
      mockEmailOwner(overrides)

      const response = await postExternalLogin()

      await expectError(response, status, code)
      expect(db.transaction).not.toHaveBeenCalled()
      expect(sendMail).not.toHaveBeenCalled()
    })

    it('signs in and keeps the Google account already linked when it is another one', async () => {
      await mockGoogleAccount()
      mockEmailOwner()
      mockLinkInsert([])
      vi.mocked(db.query.externalAccounts.findFirst)
        .mockResolvedValueOnce(undefined)
        .mockResolvedValueOnce({ userId: OWNER.id } as never)

      const response = await postExternalLogin()

      const body = externalLoginResponseSchema.parse(await response.json())
      expect(response.status).toBe(200)
      expect(body).toMatchObject({
        isNewAccount: false,
        isNewlyLinked: false,
        isPasswordRemoved: false,
        user: { id: OWNER.id },
      })
      expect(db.delete).not.toHaveBeenCalled()
      expect(sendMail).not.toHaveBeenCalled()
    })

    it('opens nothing when the Google account was just linked to another account', async () => {
      await mockGoogleAccount()
      mockEmailOwner()
      mockLinkInsert([])

      const response = await postExternalLogin()

      await expectError(response, 409, ErrorCode.OAUTH_EMAIL_TAKEN)
      expect(sendMail).not.toHaveBeenCalled()
    })
  })

  describe('returning account', () => {
    it('is found by its Google id, whatever its current Google email', async () => {
      await mockGoogleAccount({ email: 'new-address@gmail.com', email_verified: false })
      mockStoredAccount()

      const response = await postExternalLogin()

      const body = externalLoginResponseSchema.parse(await response.json())
      const lookup = vi.mocked(db.query.externalAccounts.findFirst).mock.calls[0]?.[0]
      expect(renderSql(lookup?.where as SQL)).toMatchObject({
        sql: '("external_accounts"."provider" = $1 and "external_accounts"."provider_account_id" = $2)',
        params: ['google', GOOGLE_ID],
      })
      expect(response.status).toBe(200)
      expect(body.isNewAccount).toBe(false)
      expect(body.user).toMatchObject({ id: GOOGLE_USER.id, email: 'zoe@gmail.com' })
      expect(downloadPublicImage).not.toHaveBeenCalled()
    })

    it.each([
      ['a banned account', { bannedAt: new Date() }, 403, ErrorCode.ACCOUNT_BANNED],
      ['a deleted account', { deletedAt: new Date() }, 401, ErrorCode.UNAUTHORIZED],
    ])('opens no session for %s', async (_account, overrides, status, code) => {
      await mockGoogleAccount()
      mockStoredAccount(overrides)

      const response = await postExternalLogin()

      await expectError(response, status, code)
      expect(db.insert).not.toHaveBeenCalled()
    })
  })

  describe('Google failures', () => {
    it('answers 400 for a used or expired code', async () => {
      googleTokenEndpoint.mockResolvedValue(
        Response.json(
          { error: 'invalid_grant', error_description: 'Bad Request' },
          { status: 400 },
        ),
      )

      const response = await postExternalLogin()

      await expectError(response, 400, ErrorCode.INVALID_OAUTH_CODE)
    })

    it.each([
      [
        'refuses our credentials',
        () => Response.json({ error: 'invalid_client' }, { status: 401 }),
      ],
      ['answers an HTML error page', () => new Response('<html>', { status: 503 })],
      ['answers without an ID token', () => Response.json({ access_token: 'token' })],
      ['is unreachable', () => Promise.reject(new TypeError('fetch failed: secret-host'))],
    ])('answers 502 when Google %s', async (_reason, answer) => {
      const errorSpy = vi.spyOn(logger, 'error').mockImplementation(() => undefined)
      googleTokenEndpoint.mockImplementation(answer)

      const response = await postExternalLogin()

      const logs = JSON.stringify(errorSpy.mock.calls)
      await expectError(response, 502, ErrorCode.OAUTH_PROVIDER_UNAVAILABLE)
      expect(logs).toMatch(/auth_google_exchange_failed|auth_external_provider_unavailable/)
      expect(logs).not.toMatch(/secret|4\/0Ab_code|vvvv/)
    })

    it.each([
      ['issued for another application', { audience: 'another-client-id' }],
      ['issued by someone else', { issuer: 'https://accounts.example.com' }],
    ])('never trusts an ID token %s', async (_reason, options) => {
      vi.spyOn(logger, 'error').mockImplementation(() => undefined)
      mockIdToken(await signIdToken({}, options))

      const response = await postExternalLogin()

      await expectError(response, 502, ErrorCode.OAUTH_PROVIDER_UNAVAILABLE)
      expect(db.query.externalAccounts.findFirst).not.toHaveBeenCalled()
    })

    it('never trusts an ID token signed with another key', async () => {
      vi.spyOn(logger, 'error').mockImplementation(() => undefined)
      const { privateKey } = await generateKeyPair('RS256')
      mockIdToken(await signIdToken({}, { key: privateKey }))

      const response = await postExternalLogin()

      await expectError(response, 502, ErrorCode.OAUTH_PROVIDER_UNAVAILABLE)
      expect(db.query.externalAccounts.findFirst).not.toHaveBeenCalled()
    })
  })

  it('answers 422 for a provider it does not know', async () => {
    const response = await postExternalLogin(LOGIN_INPUT, 'myspace')

    await expectError(response, 422, ErrorCode.UNPROCESSABLE_ENTITY)
  })

  it('answers 422 for a malformed body, without calling Google', async () => {
    const response = await postExternalLogin({ ...LOGIN_INPUT, codeVerifier: 'too-short' })

    await expectError(response, 422, ErrorCode.UNPROCESSABLE_ENTITY)
    expect(googleTokenEndpoint).not.toHaveBeenCalled()
  })

  it('answers 404 without Google credentials, without calling Google', async () => {
    const configuredClientId = env.GOOGLE_CLIENT_ID
    env.GOOGLE_CLIENT_ID = ''

    const response = await postExternalLogin()

    env.GOOGLE_CLIENT_ID = configuredClientId
    await expectError(response, 404, ErrorCode.NOT_FOUND)
    expect(googleTokenEndpoint).not.toHaveBeenCalled()
  })
})
