import { describe, it, expect, vi, beforeEach } from 'vitest'
import { db } from '../../db/client.js'
import { env } from '../../config/env.js'
import { apiMultipartRequest, apiRequest } from '../../shared/test/api-request.js'
import { generateTestToken, makeAccessTokenEntry } from '../../shared/test/auth.js'
import { ONE_DAY_MS, ONE_HOUR_MS } from '../../shared/utils/time.js'
import { EXPORT_ENTITY_REGISTRY } from './export/export-entities.js'
import type { ExportEntityDescriptor } from './export/export-entities.js'
import { createEntityStringifier } from './export/csv-archive-writer.js'
import { getTableConfig, PgDialect } from 'drizzle-orm/pg-core'
import { itemContributions } from '../../db/entities/item-contributions/item-contributions.schema.js'
import { reservationDigests } from '../../db/entities/reservation-digests/reservation-digests.schema.js'
import { users } from '../../db/entities/users/users.schema.js'
import { userDeletionAudit } from '../../db/entities/user-deletion-audit/user-deletion-audit.schema.js'
import { reservedTotalExtras } from '../../db/entities/list-items/list-items.repository.js'
import { ItemStatuses } from '@keimelion/sdk/enums'
import type { SQL } from 'drizzle-orm'
import {
  MAX_FIRST_NAME_LENGTH,
  MAX_LAST_NAME_LENGTH,
  messageResponseSchema,
  usersGetProfileResponseSchema,
  usersListReservationsResponseSchema,
  usersUpdateProfileResponseSchema,
  USERNAME_TAKEN_MESSAGE,
} from '@keimelion/sdk/schemas'
import { accessTokens } from '../../db/entities/access-tokens/access-tokens.schema.js'
import { extensionCodes } from '../../db/entities/extension-codes/extension-codes.schema.js'
import { emailChangeRequests } from '../../db/entities/email-change-requests/email-change-requests.schema.js'
import { refreshTokens } from '../../db/entities/refresh-tokens/refresh-tokens.schema.js'

const SAFE_USER = {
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
  lastActiveAt: null,
  activatedAt: new Date('2024-01-01'),
  userStatus: 'active' as const,
  deletedAt: null,
  bannedAt: null,
  banReason: null,
  createdAt: new Date('2024-01-01'),
  updatedAt: new Date('2024-01-01'),
}

const ACCESS_TOKEN_ENTRY = makeAccessTokenEntry(SAFE_USER.id)
const UPLOAD_BODY_LIMIT_OVERFLOW_BYTES = 64 * 1024 + 1

describe('GET /v1/users/me', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(db.query.accessTokens.findFirst).mockResolvedValue(ACCESS_TOKEN_ENTRY)
  })

  it('returns 200 with user profile when authenticated', async () => {
    const token = await generateTestToken(SAFE_USER.id)
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(SAFE_USER)
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(SAFE_USER)

    const response = await apiRequest('/v1/users/me', { token })

    const body = (await response.json()) as { user: { email: string } }
    usersGetProfileResponseSchema.parse(body)
    expect(response.status).toBe(200)
    expect(body.user.email).toBe('user@example.com')
  })

  it('derives isCgvAccepted from cgvAcceptedAt', async () => {
    const token = await generateTestToken(SAFE_USER.id)
    const userWithoutCgv = { ...SAFE_USER, cgvAcceptedAt: null }
    vi.mocked(db.query.users.findFirst)
      .mockResolvedValueOnce(SAFE_USER)
      .mockResolvedValueOnce(SAFE_USER)
      .mockResolvedValueOnce(userWithoutCgv)
      .mockResolvedValueOnce(userWithoutCgv)

    const accepted = usersGetProfileResponseSchema.parse(
      await (await apiRequest('/v1/users/me', { token })).json(),
    )
    const notAccepted = usersGetProfileResponseSchema.parse(
      await (await apiRequest('/v1/users/me', { token })).json(),
    )

    expect(accepted.user.isCgvAccepted).toBe(true)
    expect(accepted.user.cgvAcceptedAt).toEqual(SAFE_USER.cgvAcceptedAt)
    expect(notAccepted.user.isCgvAccepted).toBe(false)
    expect(notAccepted.user.cgvAcceptedAt).toBeNull()
  })

  it('exposes the email verification deadline: createdAt + grace period while unverified, null once verified', async () => {
    const token = await generateTestToken(SAFE_USER.id)
    const createdAt = new Date()
    const unverifiedUser = {
      ...SAFE_USER,
      emailVerifiedAt: null,
      userStatus: 'unverified' as const,
      createdAt,
    }
    vi.mocked(db.query.users.findFirst)
      .mockResolvedValueOnce(unverifiedUser)
      .mockResolvedValueOnce(unverifiedUser)
    vi.mocked(db.query.users.findFirst)
      .mockResolvedValueOnce(SAFE_USER)
      .mockResolvedValueOnce(SAFE_USER)

    const unverified = usersGetProfileResponseSchema.parse(
      await (await apiRequest('/v1/users/me', { token })).json(),
    )
    const verified = usersGetProfileResponseSchema.parse(
      await (await apiRequest('/v1/users/me', { token })).json(),
    )

    const gracePeriodMs = env.EMAIL_VERIFICATION_GRACE_DAYS * ONE_DAY_MS
    expect(unverified.user.emailVerificationDeadlineAt).toEqual(
      new Date(createdAt.getTime() + gracePeriodMs),
    )
    expect(verified.user.emailVerificationDeadlineAt).toBeNull()
  })

  it('returns 401 when no authorization header is provided', async () => {
    const response = await apiRequest('/v1/users/me')
    expect(response.status).toBe(401)
  })

  it('bumps lastActiveAt after the request, throttled to once an hour, and reactivates an inactive account', async () => {
    const token = await generateTestToken(SAFE_USER.id)
    const inactiveUser = { ...SAFE_USER, userStatus: 'inactive' as const }
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(inactiveUser)
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(inactiveUser)
    vi.mocked(db.execute).mockResolvedValueOnce([] as never)

    const response = await apiRequest('/v1/users/me', { token })

    await vi.waitFor(() => {
      expect(db.execute).toHaveBeenCalledOnce()
    })
    const bump = new PgDialect().sqlToQuery(vi.mocked(db.execute).mock.calls[0]?.[0] as SQL)
    expect(response.status).toBe(200)
    expect(bump.sql).toBe(
      'UPDATE users SET last_active_at = now(), user_status = CASE WHEN "users"."user_status" = $1 THEN $2::user_status ELSE "users"."user_status" END WHERE id = $3 AND (last_active_at IS NULL OR last_active_at < now() - interval \'1 hour\')',
    )
    expect(bump.params).toEqual(['inactive', 'active', SAFE_USER.id])
  })

  it('returns 401 when JWT is expired or invalid', async () => {
    const response = await apiRequest('/v1/users/me', { token: 'invalidtoken' })
    expect(response.status).toBe(401)
  })

  it('returns 401 when user is deleted', async () => {
    const token = await generateTestToken(SAFE_USER.id)
    const deletedUser = { ...SAFE_USER, deletedAt: new Date('2024-01-01') }
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(deletedUser)

    const response = await apiRequest('/v1/users/me', { token })

    expect(response.status).toBe(401)
  })

  it('returns 403 EMAIL_NOT_VERIFIED from the verification deadline on, even with a live access token', async () => {
    const token = await generateTestToken(SAFE_USER.id)
    const gracePeriodMs = env.EMAIL_VERIFICATION_GRACE_DAYS * ONE_DAY_MS
    const overdueUser = {
      ...SAFE_USER,
      emailVerifiedAt: null,
      createdAt: new Date(Date.now() - gracePeriodMs),
    }
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(overdueUser)

    const response = await apiRequest('/v1/users/me', { token })

    const body = (await response.json()) as { code: string }
    expect(response.status).toBe(403)
    expect(body.code).toBe('EMAIL_NOT_VERIFIED')
  })

  it('still serves an unverified account before its verification deadline', async () => {
    const token = await generateTestToken(SAFE_USER.id)
    const gracePeriodMs = env.EMAIL_VERIFICATION_GRACE_DAYS * ONE_DAY_MS
    const createdAt = new Date(Date.now() - gracePeriodMs + ONE_DAY_MS)
    const unverifiedUser = {
      ...SAFE_USER,
      emailVerifiedAt: null,
      userStatus: 'unverified' as const,
      createdAt,
    }
    vi.mocked(db.query.users.findFirst)
      .mockResolvedValueOnce(unverifiedUser)
      .mockResolvedValueOnce(unverifiedUser)

    const response = await apiRequest('/v1/users/me', { token })

    expect(response.status).toBe(200)
  })

  it('reports ACCOUNT_BANNED before EMAIL_NOT_VERIFIED for an overdue banned account', async () => {
    const token = await generateTestToken(SAFE_USER.id)
    const overdueBannedUser = {
      ...SAFE_USER,
      emailVerifiedAt: null,
      bannedAt: new Date('2024-01-01'),
    }
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(overdueBannedUser)

    const response = await apiRequest('/v1/users/me', { token })

    const body = (await response.json()) as { code: string }
    expect(response.status).toBe(403)
    expect(body.code).toBe('ACCOUNT_BANNED')
  })

  it('returns 403 when user is banned', async () => {
    const token = await generateTestToken(SAFE_USER.id)
    const bannedUser = { ...SAFE_USER, bannedAt: new Date('2024-01-01') }
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(bannedUser)

    const response = await apiRequest('/v1/users/me', { token })

    expect(response.status).toBe(403)
  })

  it('exposes defaultCurrency from the user profile', async () => {
    const token = await generateTestToken(SAFE_USER.id)
    const eurUser = { ...SAFE_USER, defaultCurrencyCode: 'EUR' as const }
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(eurUser)
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(eurUser)

    const response = await apiRequest('/v1/users/me', { token })

    const body = (await response.json()) as { user: { defaultCurrency: string } }
    expect(response.status).toBe(200)
    expect(body.user.defaultCurrency).toBe('EUR')
  })
})

describe('PATCH /v1/users/me', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(db.query.accessTokens.findFirst).mockResolvedValue(ACCESS_TOKEN_ENTRY)
  })

  it('returns 200 with updated profile when body is valid', async () => {
    const token = await generateTestToken(SAFE_USER.id)
    const updatedUser = { ...SAFE_USER, username: 'newusername' }

    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(SAFE_USER)
    vi.mocked(db.update).mockReturnValueOnce({
      set: vi.fn().mockReturnValueOnce({
        where: vi.fn().mockReturnValueOnce({
          returning: vi.fn().mockResolvedValueOnce([updatedUser]),
        }),
      }),
    } as never)

    const response = await apiRequest('/v1/users/me', {
      method: 'PATCH',
      token,
      body: { username: 'newusername' },
    })

    const body = (await response.json()) as { user: { username: string } }
    usersUpdateProfileResponseSchema.parse(body)
    expect(response.status).toBe(200)
    expect(body.user.username).toBe('newusername')
  })

  it('returns 409 USERNAME_TAKEN when another account uses the username', async () => {
    const token = await generateTestToken(SAFE_USER.id)
    const uniqueViolation = Object.assign(new Error('duplicate key'), {
      code: '23505',
      constraint_name: 'users_username_unique',
    })

    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(SAFE_USER)
    vi.mocked(db.update).mockReturnValueOnce({
      set: vi.fn().mockReturnValueOnce({
        where: vi.fn().mockReturnValueOnce({
          returning: vi.fn().mockRejectedValueOnce(uniqueViolation),
        }),
      }),
    } as never)

    const response = await apiRequest('/v1/users/me', {
      method: 'PATCH',
      token,
      body: { username: 'taken' },
    })

    const body = (await response.json()) as { code: string; message: string }
    expect(response.status).toBe(409)
    expect(body).toMatchObject({ code: 'USERNAME_TAKEN', message: USERNAME_TAKEN_MESSAGE })
  })

  it('keeps returning the current avatar when the avatar is not changed', async () => {
    const token = await generateTestToken(SAFE_USER.id)
    const avatarImage = {
      id: '00000000-0000-0000-0000-00000000e001',
      hash: 'e'.repeat(64),
      fileKey: 'ee/ee/' + 'e'.repeat(64),
      mime: 'image/png',
      sizeBytes: 4,
      width: 640,
      height: 480,
      uploadedBy: SAFE_USER.id,
      createdAt: new Date('2024-05-01'),
      updatedAt: new Date('2024-05-01'),
    }
    const userWithAvatar = { ...SAFE_USER, avatarImageId: avatarImage.id }

    vi.mocked(db.query.users.findFirst)
      .mockResolvedValueOnce(SAFE_USER)
      .mockResolvedValueOnce({ ...userWithAvatar, avatarImage } as never)
    vi.mocked(db.update).mockReturnValueOnce({
      set: vi.fn().mockReturnValueOnce({
        where: vi.fn().mockReturnValueOnce({
          returning: vi
            .fn()
            .mockResolvedValueOnce([{ ...userWithAvatar, username: 'newusername' }]),
        }),
      }),
    } as never)

    const response = await apiRequest('/v1/users/me', {
      method: 'PATCH',
      token,
      body: { username: 'newusername' },
    })

    const body = (await response.json()) as {
      user: { avatar: { id: string; urls: { md: string } } | null }
    }
    expect(response.status).toBe(200)
    expect(body.user.avatar?.id).toBe(avatarImage.id)
    expect(body.user.avatar?.urls.md).toContain('-800.webp')
    expect(vi.mocked(db.delete)).not.toHaveBeenCalled()
  })

  it('returns 422 when avatarUrl is sent (avatars are upload-only)', async () => {
    const token = await generateTestToken(SAFE_USER.id)
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(SAFE_USER)

    const response = await apiRequest('/v1/users/me', {
      method: 'PATCH',
      token,
      body: { avatarUrl: 'https://example.com/avatar.png' },
    })

    expect(response.status).toBe(422)
  })

  it('returns 422 when username contains invalid characters', async () => {
    const token = await generateTestToken(SAFE_USER.id)
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(SAFE_USER)

    const response = await apiRequest('/v1/users/me', {
      method: 'PATCH',
      token,
      body: { username: 'invalid username@' },
    })

    expect(response.status).toBe(422)
  })

  it('returns 200 and persists defaultCurrencyCode when defaultCurrency is provided', async () => {
    const token = await generateTestToken(SAFE_USER.id)
    const updatedUser = { ...SAFE_USER, defaultCurrencyCode: 'EUR' as const }
    const setMock = vi.fn().mockReturnValueOnce({
      where: vi.fn().mockReturnValueOnce({
        returning: vi.fn().mockResolvedValueOnce([updatedUser]),
      }),
    })

    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(SAFE_USER)
    vi.mocked(db.update).mockReturnValueOnce({ set: setMock } as never)

    const response = await apiRequest('/v1/users/me', {
      method: 'PATCH',
      token,
      body: { defaultCurrency: 'EUR' },
    })

    const body = (await response.json()) as { user: { defaultCurrency: string } }
    expect(response.status).toBe(200)
    expect(body.user.defaultCurrency).toBe('EUR')
    expect(setMock).toHaveBeenCalledOnce()
    const setArgs = setMock.mock.calls[0]?.[0] as Record<string, unknown>
    expect(setArgs.defaultCurrencyCode).toBe('EUR')
    expect(setArgs).not.toHaveProperty('defaultCurrency')
  })

  it('returns 422 when defaultCurrency is not a supported ISO code', async () => {
    const token = await generateTestToken(SAFE_USER.id)
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(SAFE_USER)

    const response = await apiRequest('/v1/users/me', {
      method: 'PATCH',
      token,
      body: { defaultCurrency: 'XYZ' },
    })

    expect(response.status).toBe(422)
  })

  it('silently strips password fields from the body — password is never touched', async () => {
    const token = await generateTestToken(SAFE_USER.id)
    const updatedUser = { ...SAFE_USER, username: 'legit' }
    const setMock = vi.fn().mockReturnValueOnce({
      where: vi.fn().mockReturnValueOnce({
        returning: vi.fn().mockResolvedValueOnce([updatedUser]),
      }),
    })

    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(SAFE_USER)
    vi.mocked(db.update).mockReturnValueOnce({ set: setMock } as never)

    const response = await apiRequest('/v1/users/me', {
      method: 'PATCH',
      token,
      body: {
        username: 'legit',
        password: 'evil-plaintext',
        passwordHash: 'evil-hash',
        role: 'admin',
        bannedAt: null,
      },
    })

    expect(response.status).toBe(200)
    expect(setMock).toHaveBeenCalledOnce()
    const setArgs = setMock.mock.calls[0]?.[0] as Record<string, unknown>
    expect(setArgs).not.toHaveProperty('password')
    expect(setArgs).not.toHaveProperty('passwordHash')
    expect(setArgs).not.toHaveProperty('role')
    expect(setArgs).not.toHaveProperty('bannedAt')
  })
})

describe('POST /v1/users/me/change-password', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(db.query.accessTokens.findFirst).mockResolvedValue(ACCESS_TOKEN_ENTRY)
  })

  it('returns 200 with message and revokes all tokens when current password is correct', async () => {
    const bcrypt = await import('bcryptjs')
    const hash = await bcrypt.default.hash('OldPassword1', 4)
    const token = await generateTestToken(SAFE_USER.id)
    const userWithHash = { ...SAFE_USER, passwordHash: hash }

    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(SAFE_USER)
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(userWithHash)

    const response = await apiRequest('/v1/users/me/change-password', {
      method: 'POST',
      token,
      body: { currentPassword: 'OldPassword1', newPassword: 'NewPassword9' },
    })

    const body = (await response.json()) as { message: string }
    messageResponseSchema.parse(body)
    expect(response.status).toBe(200)
    expect(body.message).toBe('Password changed successfully')
    expect(vi.mocked(db.transaction)).toHaveBeenCalledOnce()
  })

  it('cancels a pending email change and signs the user out everywhere: access tokens, refresh tokens and extension codes', async () => {
    const bcrypt = await import('bcryptjs')
    const hash = await bcrypt.default.hash('OldPassword1', 4)
    const token = await generateTestToken(SAFE_USER.id)
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(SAFE_USER)
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce({ ...SAFE_USER, passwordHash: hash })
    const tx = buildDeletionTx()
    vi.mocked(db.transaction).mockImplementationOnce((callback) => callback(tx as never))

    await apiRequest('/v1/users/me/change-password', {
      method: 'POST',
      token,
      body: { currentPassword: 'OldPassword1', newPassword: 'NewPassword9' },
    })

    expect(tx.delete).toHaveBeenCalledTimes(4)
    expect(tx.delete).toHaveBeenCalledWith(emailChangeRequests)
    expect(tx.delete).toHaveBeenCalledWith(accessTokens)
    expect(tx.delete).toHaveBeenCalledWith(refreshTokens)
    expect(tx.delete).toHaveBeenCalledWith(extensionCodes)
  })

  it('returns 401 when no authorization header is provided', async () => {
    const response = await apiRequest('/v1/users/me/change-password', {
      method: 'POST',
      body: { currentPassword: 'OldPassword1', newPassword: 'NewPassword9' },
    })

    expect(response.status).toBe(401)
  })

  it('returns 422 when currentPassword is missing', async () => {
    const token = await generateTestToken(SAFE_USER.id)
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(SAFE_USER)

    const response = await apiRequest('/v1/users/me/change-password', {
      method: 'POST',
      token,
      body: { newPassword: 'NewPassword9' },
    })

    expect(response.status).toBe(422)
  })

  it('returns 422 when newPassword is missing', async () => {
    const token = await generateTestToken(SAFE_USER.id)
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(SAFE_USER)

    const response = await apiRequest('/v1/users/me/change-password', {
      method: 'POST',
      token,
      body: { currentPassword: 'OldPassword1' },
    })

    expect(response.status).toBe(422)
  })

  it('returns 422 when newPassword is the same as currentPassword', async () => {
    const token = await generateTestToken(SAFE_USER.id)
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(SAFE_USER)

    const response = await apiRequest('/v1/users/me/change-password', {
      method: 'POST',
      token,
      body: { currentPassword: 'SamePassword1', newPassword: 'SamePassword1' },
    })

    expect(response.status).toBe(422)
  })

  it('returns 400 with INVALID_CREDENTIALS when currentPassword does not match', async () => {
    const bcrypt = await import('bcryptjs')
    const hash = await bcrypt.default.hash('OldPassword1', 4)
    const token = await generateTestToken(SAFE_USER.id)
    const userWithHash = { ...SAFE_USER, passwordHash: hash }

    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(SAFE_USER)
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(userWithHash)

    const response = await apiRequest('/v1/users/me/change-password', {
      method: 'POST',
      token,
      body: { currentPassword: 'WrongPassword1', newPassword: 'NewPassword9' },
    })

    const body = (await response.json()) as { code: string }
    expect(response.status).toBe(400)
    expect(body.code).toBe('INVALID_CREDENTIALS')
  })

  it('returns 400 with INVALID_OPERATION when user has no password (OAuth user)', async () => {
    const token = await generateTestToken(SAFE_USER.id)
    const oauthUser = { ...SAFE_USER, passwordHash: null }

    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(SAFE_USER)
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(oauthUser)

    const response = await apiRequest('/v1/users/me/change-password', {
      method: 'POST',
      token,
      body: { currentPassword: 'OldPassword1', newPassword: 'NewPassword9' },
    })

    const body = (await response.json()) as { code: string }
    expect(response.status).toBe(400)
    expect(body.code).toBe('INVALID_OPERATION')
  })
})

function buildDeletionTx() {
  return {
    insert: vi.fn(() => ({ values: vi.fn(() => Promise.resolve([])) })),
    update: vi.fn(() => ({
      set: vi.fn(() => ({
        where: vi.fn(() => ({
          returning: vi.fn(() => Promise.resolve([{ ...SAFE_USER, deletedAt: new Date() }])),
        })),
      })),
    })),
    delete: vi.fn(() => ({ where: vi.fn(() => Promise.resolve([])) })),
  }
}

describe('DELETE /v1/users/me', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(db.query.accessTokens.findFirst).mockResolvedValue(ACCESS_TOKEN_ENTRY)
  })

  it('returns 200 and runs the full RGPD deletion transaction', async () => {
    const token = await generateTestToken(SAFE_USER.id)

    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(SAFE_USER)
    vi.mocked(db.transaction).mockImplementationOnce((callback) =>
      callback(buildDeletionTx() as never),
    )

    const response = await apiRequest('/v1/users/me', { method: 'DELETE', token })

    const body = (await response.json()) as { message: string }
    messageResponseSchema.parse(body)
    expect(response.status).toBe(200)
    expect(body.message).toBe('Account deleted successfully')
    expect(vi.mocked(db.transaction)).toHaveBeenCalledOnce()
  })

  it('anonymizes PII and records the audit with the original email', async () => {
    const token = await generateTestToken(SAFE_USER.id)

    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(SAFE_USER)

    const tx = buildDeletionTx()
    vi.mocked(db.transaction).mockImplementationOnce((callback) => callback(tx as never))

    await apiRequest('/v1/users/me', { method: 'DELETE', token })

    const updateResult = tx.update.mock.results[0]
    expect(updateResult).toBeDefined()
    const setMock = (updateResult?.value as { set: ReturnType<typeof vi.fn> }).set
    const setArgs = setMock.mock.calls[0]?.[0] as Record<string, unknown>

    expect(setArgs.email).toMatch(/^deleted_.*@deleted\.keimelion\.fr$/)
    expect(setArgs.username).toBeNull()
    expect(setArgs.firstName).toBeNull()
    expect(setArgs.lastName).toBeNull()
    expect(setArgs.avatarImageId).toBeNull()
    expect(setArgs.passwordHash).toBeNull()
    expect(setArgs.emailVerifyTokenHash).toBeNull()
    expect(setArgs.emailVerifyTokenExpiresAt).toBeNull()
    expect(tx.delete).toHaveBeenCalledWith(emailChangeRequests)
    expect(setArgs.deletedAt).toBeInstanceOf(Date)
    expect(setArgs.userStatus).toBe('pending_deletion')

    const insertResult = tx.insert.mock.results[0]
    expect(insertResult).toBeDefined()
    const valuesMock = (insertResult?.value as { values: ReturnType<typeof vi.fn> }).values
    const auditArgs = valuesMock.mock.calls[0]?.[0] as Record<string, unknown>

    expect(auditArgs.email).toBe(SAFE_USER.email)
    expect(auditArgs.reason).toBe('user_request')
    expect(auditArgs.deletedAt).toBeInstanceOf(Date)
    expect(auditArgs).not.toHaveProperty('hardDeletedAt')
  })

  it('revokes all access tokens, refresh tokens and extension codes within the transaction', async () => {
    const token = await generateTestToken(SAFE_USER.id)

    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(SAFE_USER)

    const tx = buildDeletionTx()
    vi.mocked(db.transaction).mockImplementationOnce((callback) => callback(tx as never))

    await apiRequest('/v1/users/me', { method: 'DELETE', token })

    expect(tx.delete).toHaveBeenCalledTimes(4)
    expect(tx.delete).toHaveBeenCalledWith(extensionCodes)
  })

  it('returns 401 when not authenticated', async () => {
    const response = await apiRequest('/v1/users/me', { method: 'DELETE' })
    expect(response.status).toBe(401)
  })
})

describe('GET /v1/users/me/export', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(db.query.accessTokens.findFirst).mockResolvedValue(ACCESS_TOKEN_ENTRY)
  })

  it('returns 200 with JSON export when format=json', async () => {
    const token = await generateTestToken(SAFE_USER.id)
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(SAFE_USER)
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(SAFE_USER)

    const response = await apiRequest('/v1/users/me/export?format=json', { token })

    expect(response.status).toBe(200)
    expect(response.headers.get('Content-Type')).toContain('application/json')
    expect(response.headers.get('Content-Disposition')).toBe(
      'attachment; filename="keimelion-export.json"',
    )

    const body = (await response.json()) as { profile: { email: string; passwordHash?: string } }
    expect(body.profile.email).toBe(SAFE_USER.email)
    expect(body.profile).not.toHaveProperty('passwordHash')
  })

  it('exports isCgvAccepted derived from cgvAcceptedAt in the profile', async () => {
    const token = await generateTestToken(SAFE_USER.id)
    const userWithoutCgv = { ...SAFE_USER, cgvAcceptedAt: null }
    vi.mocked(db.query.users.findFirst)
      .mockResolvedValueOnce(SAFE_USER)
      .mockResolvedValueOnce(SAFE_USER)
      .mockResolvedValueOnce(userWithoutCgv)
      .mockResolvedValueOnce(userWithoutCgv)
    const profileDescriptor = EXPORT_ENTITY_REGISTRY.find(
      (descriptor) => descriptor.filename === 'profile.csv',
    )

    const accepted = (await (
      await apiRequest('/v1/users/me/export?format=json', { token })
    ).json()) as { profile: { isCgvAccepted: boolean; cgvAcceptedAt: string | null } }
    const notAccepted = (await (
      await apiRequest('/v1/users/me/export?format=json', { token })
    ).json()) as { profile: { isCgvAccepted: boolean; cgvAcceptedAt: string | null } }

    expect(accepted.profile.isCgvAccepted).toBe(true)
    expect(accepted.profile.cgvAcceptedAt).toBe(SAFE_USER.cgvAcceptedAt.toISOString())
    expect(notAccepted.profile.isCgvAccepted).toBe(false)
    expect(notAccepted.profile.cgvAcceptedAt).toBeNull()
    expect(profileDescriptor?.columns).toContain('isCgvAccepted')
  })

  it('returns JSON export by default when format param is absent', async () => {
    const token = await generateTestToken(SAFE_USER.id)
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(SAFE_USER)
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(SAFE_USER)

    const response = await apiRequest('/v1/users/me/export', { token })

    expect(response.status).toBe(200)
    expect(response.headers.get('Content-Type')).toContain('application/json')
    expect(response.headers.get('Content-Disposition')).toBe(
      'attachment; filename="keimelion-export.json"',
    )
  })

  it('returns 200 with ZIP archive when format=csv', async () => {
    const token = await generateTestToken(SAFE_USER.id)
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(SAFE_USER)
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(SAFE_USER)

    const response = await apiRequest('/v1/users/me/export?format=csv', { token })

    expect(response.status).toBe(200)
    expect(response.headers.get('Content-Type')).toContain('application/zip')
    expect(response.headers.get('Content-Disposition')).toBe(
      'attachment; filename="keimelion-export.zip"',
    )

    const buffer = await response.arrayBuffer()
    expect(buffer.byteLength).toBeGreaterThan(0)
  })

  it('returns 422 when format is unsupported', async () => {
    const token = await generateTestToken(SAFE_USER.id)
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(SAFE_USER)

    const response = await apiRequest('/v1/users/me/export?format=xml', { token })

    expect(response.status).toBe(422)
  })

  it('returns 401 when not authenticated', async () => {
    const response = await apiRequest('/v1/users/me/export')
    expect(response.status).toBe(401)
  })

  it('neutralizes CSV formula injection — escape_formulas prefixes dangerous cells', async () => {
    const { Stringifier } = await import('csv-stringify')

    const stringifier = new Stringifier({
      header: true,
      columns: ['username', 'email'],
      escape_formulas: true,
    })

    const chunks: string[] = []
    stringifier.on('data', (chunk: Buffer | string) => {
      chunks.push(chunk.toString())
    })

    stringifier.write({ username: '=SUM(1+1)', email: '+attack@example.com' })
    stringifier.end()

    await new Promise<void>((resolve) => stringifier.on('end', resolve))

    const csvOutput = chunks.join('')
    expect(csvOutput).toContain("'=SUM(1+1)")
    expect(csvOutput).toContain("'+attack@example.com")
    expect(csvOutput).not.toMatch(/,=SUM/)
    expect(csvOutput).not.toMatch(/,\+attack/)
  })

  it('returns application/zip for CSV export and advertises utf-8 charset on JSON export', async () => {
    const token = await generateTestToken(SAFE_USER.id)
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(SAFE_USER)
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(SAFE_USER)

    const csvResponse = await apiRequest('/v1/users/me/export?format=csv', { token })
    expect(csvResponse.headers.get('Content-Type')).toContain('application/zip')

    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(SAFE_USER)
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(SAFE_USER)

    const jsonResponse = await apiRequest('/v1/users/me/export?format=json', { token })
    expect(jsonResponse.headers.get('Content-Type')).toContain('charset=utf-8')
  })

  it('includes items, itemSources, and listItems keys in JSON export', async () => {
    const token = await generateTestToken(SAFE_USER.id)
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(SAFE_USER)
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(SAFE_USER)

    const mockItem = {
      id: '00000000-0000-0000-0000-000000000020',
      name: 'Test Item',
      description: null,
      imageId: null,
      createdByUserId: SAFE_USER.id,
      createdAt: new Date('2024-01-01'),
      updatedAt: new Date('2024-01-01'),
    }

    vi.mocked(db.query.items.findMany).mockResolvedValueOnce([mockItem] as never)
    vi.mocked(db.query.items.findMany).mockResolvedValueOnce([mockItem] as never)
    vi.mocked(db.query.itemSources.findMany).mockResolvedValueOnce([])
    vi.mocked(db.query.listUsers.findMany).mockResolvedValueOnce([])

    const response = await apiRequest('/v1/users/me/export?format=json', { token })

    expect(response.status).toBe(200)
    const body = (await response.json()) as {
      items: unknown[]
      itemSources: unknown[]
      listItems: unknown[]
    }
    expect(body).toHaveProperty('items')
    expect(body).toHaveProperty('itemSources')
    expect(body).toHaveProperty('listItems')
    expect(Array.isArray(body.items)).toBe(true)
  })

  it('does not expose sensitive fields in item export — no createdByUserId-linked tokens', async () => {
    const token = await generateTestToken(SAFE_USER.id)
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(SAFE_USER)
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(SAFE_USER)

    vi.mocked(db.query.items.findMany).mockResolvedValueOnce([])
    vi.mocked(db.query.items.findMany).mockResolvedValueOnce([])
    vi.mocked(db.query.itemSources.findMany).mockResolvedValueOnce([])
    vi.mocked(db.query.listUsers.findMany).mockResolvedValueOnce([])

    const response = await apiRequest('/v1/users/me/export?format=json', { token })

    expect(response.status).toBe(200)
    const body = (await response.json()) as { profile: { passwordHash?: string } }
    expect(body.profile).not.toHaveProperty('passwordHash')
  })

  it('never exports the email verification token hash kept after verification', async () => {
    const keptTokenHash = 'f'.repeat(64)
    const verifiedUserWithKeptToken = {
      ...SAFE_USER,
      emailVerifyTokenHash: keptTokenHash,
      emailVerifyTokenExpiresAt: new Date(Date.now() + ONE_HOUR_MS),
    }
    const token = await generateTestToken(SAFE_USER.id)
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(verifiedUserWithKeptToken)
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(verifiedUserWithKeptToken)
    const profileDescriptor = EXPORT_ENTITY_REGISTRY.find(
      (descriptor) => descriptor.filename === 'profile.csv',
    )

    const response = await apiRequest('/v1/users/me/export?format=json', { token })

    const rawBody = await response.text()
    expect(response.status).toBe(200)
    expect(rawBody).toContain(SAFE_USER.email)
    expect(rawBody).not.toContain(keptTokenHash)
    expect(rawBody).not.toContain('emailVerifyToken')
    expect(profileDescriptor?.columns).not.toContain('emailVerifyTokenHash')
    expect(profileDescriptor?.columns).not.toContain('emailVerifyTokenExpiresAt')
  })

  it('includes items and list-items in CSV ZIP archive', async () => {
    const token = await generateTestToken(SAFE_USER.id)
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(SAFE_USER)
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(SAFE_USER)

    const response = await apiRequest('/v1/users/me/export?format=csv', { token })

    expect(response.status).toBe(200)
    expect(response.headers.get('Content-Type')).toContain('application/zip')
    const buffer = await response.arrayBuffer()
    expect(buffer.byteLength).toBeGreaterThan(0)
  })

  it('includes shopId in itemSources export — column is in allow-list and mapper exposes it', () => {
    const itemSourcesDescriptor = EXPORT_ENTITY_REGISTRY.find(
      (descriptor) => descriptor.filename === 'item-sources.csv',
    )
    expect(itemSourcesDescriptor).toBeDefined()
    expect(itemSourcesDescriptor?.columns).toContain('shopId')
  })

  describe('item sources URLs (KEI-168)', () => {
    const ITEM_SOURCE_ROW = {
      id: '00000000-0000-0000-0000-000000000030',
      itemId: '00000000-0000-0000-0000-000000000020',
      shopId: null,
      sourceUrl: 'https://shop.example/p?id=1',
      originalUrl: 'https://shop.example/p?id=1&utm_source=news',
      affiliateUrl: 'https://shop.example/p?id=1&aff=keimelion',
      price: '10.00',
      currency: 'EUR',
      createdByUserId: SAFE_USER.id,
      createdAt: new Date('2024-01-01'),
      updatedAt: new Date('2024-01-01'),
    }

    function findItemSourcesDescriptor(): ExportEntityDescriptor | undefined {
      return EXPORT_ENTITY_REGISTRY.find((descriptor) => descriptor.filename === 'item-sources.csv')
    }

    it('includes originalUrl but not affiliateUrl in the item-sources.csv allow-list', () => {
      const descriptor = findItemSourcesDescriptor()

      expect(descriptor?.columns).toContain('originalUrl')
      expect(descriptor?.columns).not.toContain('affiliateUrl')
    })

    it('maps originalUrl and never affiliateUrl into the item-sources.csv rows', async () => {
      vi.mocked(db.query.itemSources.findMany).mockResolvedValueOnce([ITEM_SOURCE_ROW] as never)

      const rows = await findItemSourcesDescriptor()?.fetchRows(SAFE_USER.id)

      expect(rows).toHaveLength(1)
      expect(rows?.[0]).toMatchObject({
        sourceUrl: ITEM_SOURCE_ROW.sourceUrl,
        originalUrl: ITEM_SOURCE_ROW.originalUrl,
      })
      expect(rows?.[0]).not.toHaveProperty('affiliateUrl')
    })

    it('selects the sources the user submitted, whoever created their item', async () => {
      vi.mocked(db.query.itemSources.findMany).mockResolvedValueOnce([ITEM_SOURCE_ROW] as never)

      await findItemSourcesDescriptor()?.fetchRows(SAFE_USER.id)

      const [query] = vi.mocked(db.query.itemSources.findMany).mock.calls[0] ?? []
      const where = new PgDialect().sqlToQuery(query?.where as SQL)
      expect(where.sql).toBe('"item_sources"."created_by_user_id" = $1')
      expect(where.params).toEqual([SAFE_USER.id])
    })

    it('includes originalUrl but not affiliateUrl in the JSON export itemSources', async () => {
      const token = await generateTestToken(SAFE_USER.id)
      vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(SAFE_USER)
      vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(SAFE_USER)
      vi.mocked(db.query.itemSources.findMany).mockResolvedValueOnce([ITEM_SOURCE_ROW] as never)

      const response = await apiRequest('/v1/users/me/export?format=json', { token })

      expect(response.status).toBe(200)
      const body = (await response.json()) as { itemSources: Record<string, unknown>[] }
      expect(body.itemSources).toHaveLength(1)
      expect(body.itemSources[0]).toMatchObject({
        id: ITEM_SOURCE_ROW.id,
        originalUrl: ITEM_SOURCE_ROW.originalUrl,
      })
      expect(body.itemSources[0]).not.toHaveProperty('affiliateUrl')
    })
  })

  it('registers lists.csv with the exact allow-list required by RGPD', () => {
    const listsDescriptor = EXPORT_ENTITY_REGISTRY.find(
      (descriptor) => descriptor.filename === 'lists.csv',
    )
    expect(listsDescriptor).toBeDefined()
    expect(listsDescriptor?.columns).toEqual([
      'id',
      'title',
      'slug',
      'description',
      'visibility',
      'occasionTypeId',
      'eventDate',
      'personalNote',
      'isInspiration',
      'language',
      'coverImageId',
      'createdAt',
      'updatedAt',
    ])
  })

  it('fetches owner-scoped lists for RGPD without list status nor deletion date', async () => {
    const listsDescriptor = EXPORT_ENTITY_REGISTRY.find(
      (descriptor) => descriptor.filename === 'lists.csv',
    )
    const ownedList = {
      id: '00000000-0000-0000-0000-0000000000a1',
      occasionTypeId: null,
      eventDate: '2026-12-25',
      title: 'Owned',
      slug: 'owned-a1',
      description: null,
      visibility: 'public' as const,
      isInspiration: true,
      personalNote: 'My picks',
      language: 'en' as const,
      coverImageId: '00000000-0000-0000-0000-0000000000b1',
      createdAt: new Date('2024-01-01'),
      updatedAt: new Date('2024-01-01'),
    }

    vi.mocked(db.query.listUsers.findMany).mockResolvedValueOnce([
      { listId: ownedList.id },
    ] as never)
    vi.mocked(db.query.lists.findMany).mockResolvedValueOnce([ownedList] as never)

    expect(listsDescriptor).toBeDefined()
    const rows = await (
      listsDescriptor as { fetchRows: (userId: string) => Promise<object[]> }
    ).fetchRows(SAFE_USER.id)
    expect(rows).toHaveLength(1)
    const [row] = rows as {
      eventDate: string | null
      visibility: string
      personalNote: string | null
      isInspiration: boolean
      language: string | null
      coverImageId: string | null
    }[]
    expect(row?.eventDate).toBe('2026-12-25')
    expect(row?.visibility).toBe('public')
    expect(row?.personalNote).toBe('My picks')
    expect(row?.isInspiration).toBe(true)
    expect(row?.language).toBe('en')
    expect(row?.coverImageId).toBe(ownedList.coverImageId)
    expect(row).not.toHaveProperty('listStatus')
    expect(row).not.toHaveProperty('deletedAt')
  })

  it("exports the user's viewer memberships but never the viewers of their own lists", async () => {
    const listUsersDescriptor = EXPORT_ENTITY_REGISTRY.find(
      (descriptor) => descriptor.filename === 'list-users.csv',
    )
    vi.mocked(db.query.listUsers.findMany).mockResolvedValueOnce([
      {
        listId: '00000000-0000-0000-0000-0000000000a1',
        role: 'viewer',
        createdAt: new Date('2026-12-01'),
        updatedAt: new Date('2026-12-02'),
      },
    ] as never)

    const rows = await listUsersDescriptor?.fetchRows(SAFE_USER.id)

    const exportQuery = vi.mocked(db.query.listUsers.findMany).mock.calls[0]?.[0]
    const where = new PgDialect().sqlToQuery(exportQuery?.where as SQL)
    expect(rows).toEqual([
      expect.objectContaining({ listId: '00000000-0000-0000-0000-0000000000a1', role: 'viewer' }),
    ])
    expect(where.sql).toContain('"list_users"."role" in (')
    expect(where.sql).toContain('or "list_users"."user_id" = $')
    expect(where.params).not.toContain('viewer')
  })

  it('returns an empty lists.csv row set when the user owns no lists', async () => {
    const listsDescriptor = EXPORT_ENTITY_REGISTRY.find(
      (descriptor) => descriptor.filename === 'lists.csv',
    )
    vi.mocked(db.query.listUsers.findMany).mockResolvedValueOnce([] as never)

    expect(listsDescriptor).toBeDefined()
    const rows = await (
      listsDescriptor as { fetchRows: (userId: string) => Promise<object[]> }
    ).fetchRows(SAFE_USER.id)
    expect(rows).toHaveLength(0)
  })

  it('includes a lists key in the JSON export payload', async () => {
    const token = await generateTestToken(SAFE_USER.id)
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(SAFE_USER)
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(SAFE_USER)

    vi.mocked(db.query.items.findMany).mockResolvedValueOnce([])
    vi.mocked(db.query.items.findMany).mockResolvedValueOnce([])
    vi.mocked(db.query.itemSources.findMany).mockResolvedValueOnce([])
    vi.mocked(db.query.listUsers.findMany).mockResolvedValueOnce([])
    vi.mocked(db.query.listUsers.findMany).mockResolvedValueOnce([])

    const response = await apiRequest('/v1/users/me/export?format=json', { token })

    expect(response.status).toBe(200)
    const body = (await response.json()) as { lists: unknown[] }
    expect(body).toHaveProperty('lists')
    expect(Array.isArray(body.lists)).toBe(true)
  })

  it('includes eventDate on each list of the JSON export payload', async () => {
    const token = await generateTestToken(SAFE_USER.id)
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(SAFE_USER)
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(SAFE_USER)
    const listWithEventDate = {
      id: '00000000-0000-0000-0000-0000000000a3',
      occasionTypeId: null,
      eventDate: '2026-12-25',
      title: 'Christmas',
      slug: 'christmas-a3',
      description: null,
      visibility: 'public' as const,
      isInspiration: false,
      personalNote: null,
      createdAt: new Date('2024-01-01'),
      updatedAt: new Date('2024-01-01'),
    }
    vi.mocked(db.query.lists.findMany).mockResolvedValueOnce([
      listWithEventDate,
      {
        ...listWithEventDate,
        id: '00000000-0000-0000-0000-0000000000a4',
        slug: 'none-a4',
        eventDate: null,
      },
    ] as never)

    const response = await apiRequest('/v1/users/me/export?format=json', { token })

    expect(response.status).toBe(200)
    const body = (await response.json()) as { lists: { id: string; eventDate: string | null }[] }
    expect(body.lists.map((list) => list.eventDate)).toEqual(['2026-12-25', null])
    for (const list of body.lists) {
      expect(list).not.toHaveProperty('listStatus')
      expect(list).not.toHaveProperty('deletedAt')
    }
  })

  it('includes personalNote, isInspiration and language on each list of the JSON export payload', async () => {
    const token = await generateTestToken(SAFE_USER.id)
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(SAFE_USER)
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(SAFE_USER)
    const creatorList = {
      id: '00000000-0000-0000-0000-0000000000a5',
      occasionTypeId: null,
      eventDate: null,
      title: 'My picks',
      slug: 'my-picks-a5',
      description: null,
      visibility: 'public' as const,
      isInspiration: true,
      personalNote: 'Gifts I would buy for myself',
      language: 'fr' as const,
      createdAt: new Date('2024-01-01'),
      updatedAt: new Date('2024-01-01'),
    }
    vi.mocked(db.query.lists.findMany).mockResolvedValueOnce([
      creatorList,
      {
        ...creatorList,
        id: '00000000-0000-0000-0000-0000000000a6',
        slug: 'plain-a6',
        isInspiration: false,
        personalNote: null,
        language: null,
      },
    ] as never)

    const response = await apiRequest('/v1/users/me/export?format=json', { token })

    expect(response.status).toBe(200)
    const body = (await response.json()) as {
      lists: { personalNote: string | null; isInspiration: boolean; language: string | null }[]
    }
    expect(body.lists).toEqual([
      expect.objectContaining({
        personalNote: 'Gifts I would buy for myself',
        isInspiration: true,
        language: 'fr',
      }),
      expect.objectContaining({ personalNote: null, isInspiration: false, language: null }),
    ])
  })

  it('excludes catalog items (createdByUserId=null) from JSON export — findItemsByCreator scopes by userId', async () => {
    const token = await generateTestToken(SAFE_USER.id)
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(SAFE_USER)
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(SAFE_USER)

    vi.mocked(db.query.items.findMany).mockResolvedValueOnce([] as never)
    vi.mocked(db.query.items.findMany).mockResolvedValueOnce([] as never)
    vi.mocked(db.query.itemSources.findMany).mockResolvedValueOnce([])
    vi.mocked(db.query.listUsers.findMany).mockResolvedValueOnce([])

    const response = await apiRequest('/v1/users/me/export?format=json', { token })

    expect(response.status).toBe(200)
    const body = (await response.json()) as { items: unknown[] }
    expect(body.items).toHaveLength(0)
  })

  it('includes a tags key in the JSON export payload with only tags created by the user', async () => {
    const token = await generateTestToken(SAFE_USER.id)
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(SAFE_USER)
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(SAFE_USER)

    const userTag = {
      id: '00000000-0000-0000-0000-00000000b001',
      name: 'gaming',
      slug: 'gaming',
      createdByUserId: SAFE_USER.id,
      createdAt: new Date('2024-01-01'),
      updatedAt: new Date('2024-01-01'),
    }

    vi.mocked(db.query.tags.findMany).mockResolvedValueOnce([userTag] as never)

    const response = await apiRequest('/v1/users/me/export?format=json', { token })

    expect(response.status).toBe(200)
    const body = (await response.json()) as {
      tags: { id: string; slug: string; name: string }[]
    }
    expect(body).toHaveProperty('tags')
    expect(body.tags).toHaveLength(1)
    expect(body.tags[0]?.slug).toBe('gaming')
  })

  it('registers tags.csv with the exact allow-list required by RGPD', () => {
    const tagsDescriptor = EXPORT_ENTITY_REGISTRY.find(
      (descriptor) => descriptor.filename === 'tags.csv',
    )
    expect(tagsDescriptor).toBeDefined()
    expect(tagsDescriptor?.columns).toEqual(['id', 'name', 'slug', 'createdAt'])
  })

  it('fetches creator-scoped tags for RGPD', async () => {
    const tagsDescriptor = EXPORT_ENTITY_REGISTRY.find(
      (descriptor) => descriptor.filename === 'tags.csv',
    )
    const userTag = {
      id: '00000000-0000-0000-0000-00000000b002',
      name: 'reading',
      slug: 'reading',
      createdByUserId: SAFE_USER.id,
      createdAt: new Date('2024-01-01'),
      updatedAt: new Date('2024-01-01'),
    }

    vi.mocked(db.query.tags.findMany).mockResolvedValueOnce([userTag] as never)

    expect(tagsDescriptor).toBeDefined()
    const rows = await (
      tagsDescriptor as { fetchRows: (userId: string) => Promise<object[]> }
    ).fetchRows(SAFE_USER.id)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toHaveProperty('slug', 'reading')
  })

  it('registers list-tags.csv with the exact allow-list required by RGPD', () => {
    const listTagsDescriptor = EXPORT_ENTITY_REGISTRY.find(
      (descriptor) => descriptor.filename === 'list-tags.csv',
    )
    expect(listTagsDescriptor).toBeDefined()
    expect(listTagsDescriptor?.columns).toEqual(['listId', 'tagId', 'createdAt', 'updatedAt'])
  })

  it('fetches owner-scoped list_tags for RGPD (transitive user link via lists)', async () => {
    const listTagsDescriptor = EXPORT_ENTITY_REGISTRY.find(
      (descriptor) => descriptor.filename === 'list-tags.csv',
    )
    const ownedListId = '00000000-0000-0000-0000-00000000c001'
    const ownedListTag = {
      listId: ownedListId,
      tagId: '00000000-0000-0000-0000-00000000c002',
      createdAt: new Date('2024-02-01'),
      updatedAt: new Date('2024-02-01'),
    }

    vi.mocked(db.query.listTags.findMany).mockResolvedValueOnce([ownedListTag] as never)

    expect(listTagsDescriptor).toBeDefined()
    const rows = await (
      listTagsDescriptor as { fetchRows: (userId: string) => Promise<object[]> }
    ).fetchRows(SAFE_USER.id)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ listId: ownedListId, tagId: ownedListTag.tagId })
    expect(rows[0]).toHaveProperty('createdAt')
    expect(rows[0]).toHaveProperty('updatedAt')
  })

  it('includes defaultCurrency in the JSON export profile section', async () => {
    const token = await generateTestToken(SAFE_USER.id)
    const eurUser = { ...SAFE_USER, defaultCurrencyCode: 'EUR' as const }
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(eurUser)
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(eurUser)

    const response = await apiRequest('/v1/users/me/export?format=json', { token })

    expect(response.status).toBe(200)
    const body = (await response.json()) as { profile: { defaultCurrency: string } }
    expect(body.profile.defaultCurrency).toBe('EUR')
  })

  it('registers profile.csv with emailVerificationDeadlineAt in the allow-list, like the JSON profile', () => {
    const profileDescriptor = EXPORT_ENTITY_REGISTRY.find(
      (descriptor) => descriptor.filename === 'profile.csv',
    )

    expect(profileDescriptor?.columns).toContain('emailVerificationDeadlineAt')
  })

  it('registers profile.csv with defaultCurrency in the allow-list', () => {
    const profileDescriptor = EXPORT_ENTITY_REGISTRY.find(
      (descriptor) => descriptor.filename === 'profile.csv',
    )
    expect(profileDescriptor).toBeDefined()
    expect(profileDescriptor?.columns).toContain('defaultCurrency')
  })

  it('includes a listTags key in the JSON export payload', async () => {
    const token = await generateTestToken(SAFE_USER.id)
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(SAFE_USER)
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(SAFE_USER)

    vi.mocked(db.query.items.findMany).mockResolvedValueOnce([])
    vi.mocked(db.query.itemSources.findMany).mockResolvedValueOnce([])
    vi.mocked(db.query.listUsers.findMany).mockResolvedValueOnce([])
    vi.mocked(db.query.listUsers.findMany).mockResolvedValueOnce([])
    vi.mocked(db.query.tags.findMany).mockResolvedValueOnce([])
    vi.mocked(db.query.listTags.findMany).mockResolvedValueOnce([
      {
        listId: '00000000-0000-0000-0000-00000000c010',
        tagId: '00000000-0000-0000-0000-00000000c011',
        createdAt: new Date('2024-02-01'),
        updatedAt: new Date('2024-02-01'),
      },
    ] as never)

    const response = await apiRequest('/v1/users/me/export?format=json', { token })

    expect(response.status).toBe(200)
    const body = (await response.json()) as {
      listTags: { listId: string; tagId: string; createdAt: string; updatedAt: string }[]
    }
    expect(body).toHaveProperty('listTags')
    expect(body.listTags).toHaveLength(1)
    expect(body.listTags[0]?.listId).toBe('00000000-0000-0000-0000-00000000c010')
  })

  it('registers list-users.csv with the membership allow-list', () => {
    const descriptor = EXPORT_ENTITY_REGISTRY.find((d) => d.filename === 'list-users.csv')
    expect(descriptor).toBeDefined()
    expect(descriptor?.columns).toEqual(['listId', 'role', 'createdAt', 'updatedAt'])
    expect(descriptor?.columns).not.toContain('userId')
  })

  it('registers list-invites.csv with the invite allow-list (no token columns)', () => {
    const descriptor = EXPORT_ENTITY_REGISTRY.find((d) => d.filename === 'list-invites.csv')
    expect(descriptor).toBeDefined()
    expect(descriptor?.columns).toEqual([
      'listId',
      'invitedEmail',
      'role',
      'inviteStatus',
      'acceptedAt',
      'createdAt',
    ])
    expect(descriptor?.columns).not.toContain('inviteTokenHash')
    expect(descriptor?.columns).not.toContain('inviteTokenExpiresAt')
  })

  it('fetches list_users for RGPD without userId', async () => {
    const descriptor = EXPORT_ENTITY_REGISTRY.find((d) => d.filename === 'list-users.csv')
    const ownedListId = '00000000-0000-0000-0000-00000000e001'
    const listUserRow = {
      id: '00000000-0000-0000-0000-00000000e002',
      listId: ownedListId,
      userId: SAFE_USER.id,
      role: 'owner' as const,
      createdAt: new Date('2024-02-01'),
      updatedAt: new Date('2024-02-01'),
    }

    vi.mocked(db.query.listUsers.findMany).mockResolvedValueOnce([listUserRow] as never)

    expect(descriptor).toBeDefined()
    const rows = await (
      descriptor as { fetchRows: (userId: string) => Promise<object[]> }
    ).fetchRows(SAFE_USER.id)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ listId: ownedListId, role: 'owner' })
    expect(rows[0]).not.toHaveProperty('userId')
    expect(rows[0]).not.toHaveProperty('id')
  })

  it('fetches list_invites for RGPD and omits inviteTokenHash / inviteTokenExpiresAt from rows', async () => {
    const descriptor = EXPORT_ENTITY_REGISTRY.find((d) => d.filename === 'list-invites.csv')
    const ownedListId = '00000000-0000-0000-0000-00000000e003'
    const inviteRow = {
      id: '00000000-0000-0000-0000-00000000e004',
      listId: ownedListId,
      invitedByUserId: SAFE_USER.id,
      invitedEmail: 'invitee@example.com',
      role: 'editor' as const,
      inviteTokenHash: 'a'.repeat(64),
      inviteTokenExpiresAt: new Date(Date.now() + 60_000),
      inviteStatus: 'pending' as const,
      acceptedAt: null,
      acceptedByUserId: null,
      createdAt: new Date('2024-02-01'),
      updatedAt: new Date('2024-02-01'),
    }

    vi.mocked(db.query.listInvites.findMany).mockResolvedValueOnce([inviteRow] as never)

    expect(descriptor).toBeDefined()
    const rows = await (
      descriptor as { fetchRows: (userId: string) => Promise<object[]> }
    ).fetchRows(SAFE_USER.id)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({
      listId: ownedListId,
      invitedEmail: 'invitee@example.com',
      role: 'editor',
      inviteStatus: 'pending',
    })
    expect(rows[0]).not.toHaveProperty('inviteTokenHash')
    expect(rows[0]).not.toHaveProperty('inviteTokenExpiresAt')
    expect(rows[0]).not.toHaveProperty('invitedByUserId')
    expect(rows[0]).not.toHaveProperty('id')
  })

  it("exports the user's editor membership on someone else's list", async () => {
    const descriptor = EXPORT_ENTITY_REGISTRY.find((d) => d.filename === 'list-users.csv')
    const foreignListId = '00000000-0000-0000-0000-00000000e030'
    vi.mocked(db.query.listUsers.findMany).mockResolvedValueOnce([
      {
        id: '00000000-0000-0000-0000-00000000e031',
        listId: foreignListId,
        userId: SAFE_USER.id,
        role: 'editor' as const,
        createdAt: new Date('2024-03-01'),
        updatedAt: new Date('2024-03-01'),
      },
    ] as never)

    const rows = await (
      descriptor as { fetchRows: (userId: string) => Promise<object[]> }
    ).fetchRows(SAFE_USER.id)
    expect(rows).toEqual([
      {
        listId: foreignListId,
        role: 'editor',
        createdAt: new Date('2024-03-01'),
        updatedAt: new Date('2024-03-01'),
      },
    ])
  })

  it("exports an invite the user accepted on someone else's list", async () => {
    const descriptor = EXPORT_ENTITY_REGISTRY.find((d) => d.filename === 'list-invites.csv')
    const foreignListId = '00000000-0000-0000-0000-00000000e040'
    vi.mocked(db.query.listInvites.findMany).mockResolvedValueOnce([
      {
        id: '00000000-0000-0000-0000-00000000e041',
        listId: foreignListId,
        invitedByUserId: '00000000-0000-0000-0000-00000000e042',
        invitedEmail: SAFE_USER.email,
        role: 'editor' as const,
        inviteTokenHash: 'c'.repeat(64),
        inviteTokenExpiresAt: new Date('2024-10-01'),
        inviteStatus: 'accepted' as const,
        acceptedAt: new Date('2024-03-02'),
        acceptedByUserId: SAFE_USER.id,
        createdAt: new Date('2024-03-01'),
        updatedAt: new Date('2024-03-02'),
      },
    ] as never)

    const rows = await (
      descriptor as { fetchRows: (userId: string) => Promise<object[]> }
    ).fetchRows(SAFE_USER.id)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ listId: foreignListId, inviteStatus: 'accepted' })
    expect(rows[0]).not.toHaveProperty('invitedByUserId')
    expect(rows[0]).not.toHaveProperty('acceptedByUserId')
  })

  it('includes listUsers and listInvites keys in the JSON export payload, an invite past its expiry as expired', async () => {
    const token = await generateTestToken(SAFE_USER.id)
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(SAFE_USER)
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(SAFE_USER)

    vi.mocked(db.query.listUsers.findMany).mockResolvedValueOnce([
      {
        id: '00000000-0000-0000-0000-00000000e011',
        listId: '00000000-0000-0000-0000-00000000e010',
        userId: SAFE_USER.id,
        role: 'owner' as const,
        createdAt: new Date('2024-02-01'),
        updatedAt: new Date('2024-02-01'),
      },
    ] as never)
    vi.mocked(db.query.listInvites.findMany).mockResolvedValueOnce([
      {
        id: '00000000-0000-0000-0000-00000000e021',
        listId: '00000000-0000-0000-0000-00000000e010',
        invitedByUserId: SAFE_USER.id,
        invitedEmail: 'later@example.com',
        role: 'editor' as const,
        inviteTokenHash: 'b'.repeat(64),
        inviteTokenExpiresAt: new Date('2024-10-01'),
        inviteStatus: 'pending' as const,
        acceptedAt: null,
        acceptedByUserId: null,
        createdAt: new Date('2024-02-01'),
        updatedAt: new Date('2024-02-01'),
      },
    ] as never)

    const response = await apiRequest('/v1/users/me/export?format=json', { token })

    expect(response.status).toBe(200)
    const body = (await response.json()) as {
      listUsers: { role: string }[]
      listInvites: { invitedEmail: string | null; role: string; inviteStatus: string }[]
    }
    expect(body).toHaveProperty('listUsers')
    expect(body).toHaveProperty('listInvites')
    expect(body.listUsers).toHaveLength(1)
    expect(body.listInvites).toHaveLength(1)
    expect(body.listInvites[0]?.invitedEmail).toBe('later@example.com')
    expect(body.listInvites[0]?.inviteStatus).toBe('expired')
    expect(JSON.stringify(body.listInvites)).not.toContain('inviteToken')
  })

  it('includes a feedback key in the JSON export payload with only entries submitted by the user', async () => {
    const token = await generateTestToken(SAFE_USER.id)
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(SAFE_USER)
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(SAFE_USER)

    const feedbackRow = {
      id: '00000000-0000-0000-0000-00000000d001',
      userId: SAFE_USER.id,
      title: 'Dark mode please',
      description: 'Would love a dark mode on the dashboard.',
      context: { url: 'https://app.keimelion.fr/dashboard' },
      status: 'open' as const,
      createdAt: new Date('2024-03-01'),
      updatedAt: new Date('2024-03-01'),
    }

    vi.mocked(db.query.feedback.findMany).mockResolvedValueOnce([feedbackRow] as never)

    const response = await apiRequest('/v1/users/me/export?format=json', { token })

    expect(response.status).toBe(200)
    const body = (await response.json()) as {
      feedback: {
        id: string
        title: string
        context: Record<string, unknown> | null
        status: string
      }[]
    }
    expect(body).toHaveProperty('feedback')
    expect(body.feedback).toHaveLength(1)
    expect(body.feedback[0]?.title).toBe('Dark mode please')
    expect(body.feedback[0]?.status).toBe('open')
    expect(body.feedback[0]?.context).toEqual({ url: 'https://app.keimelion.fr/dashboard' })
  })

  it('registers feedback.csv with the exact allow-list required by RGPD', () => {
    const feedbackDescriptor = EXPORT_ENTITY_REGISTRY.find(
      (descriptor) => descriptor.filename === 'feedback.csv',
    )
    expect(feedbackDescriptor).toBeDefined()
    expect(feedbackDescriptor?.columns).toEqual([
      'id',
      'title',
      'description',
      'context',
      'status',
      'createdAt',
      'updatedAt',
    ])
  })

  it('fetches user-scoped feedback for RGPD and surfaces context verbatim', async () => {
    const feedbackDescriptor = EXPORT_ENTITY_REGISTRY.find(
      (descriptor) => descriptor.filename === 'feedback.csv',
    )
    const row = {
      id: '00000000-0000-0000-0000-00000000d002',
      userId: SAFE_USER.id,
      title: 'Bug on mobile',
      description: 'The reservation badge is misaligned.',
      context: { viewport: { width: 375 } },
      status: 'reviewed' as const,
      createdAt: new Date('2024-03-02'),
      updatedAt: new Date('2024-03-02'),
    }

    vi.mocked(db.query.feedback.findMany).mockResolvedValueOnce([row] as never)

    expect(feedbackDescriptor).toBeDefined()
    const rows = await (
      feedbackDescriptor as { fetchRows: (userId: string) => Promise<object[]> }
    ).fetchRows(SAFE_USER.id)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({
      id: row.id,
      title: 'Bug on mobile',
      status: 'reviewed',
    })
    expect(rows[0]).toHaveProperty('context')
  })

  it('includes an images key in the JSON export payload with only images uploaded by the user', async () => {
    const token = await generateTestToken(SAFE_USER.id)
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(SAFE_USER)
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(SAFE_USER)

    const imageRow = {
      id: '00000000-0000-0000-0000-00000000e001',
      hash: 'a'.repeat(64),
      fileKey: 'aa/aa/' + 'a'.repeat(64),
      mime: 'image/webp',
      sizeBytes: 1234,
      width: 640,
      height: 480,
      uploadedBy: SAFE_USER.id,
      createdAt: new Date('2024-04-01'),
      updatedAt: new Date('2024-04-01'),
    }

    vi.mocked(db.query.images.findMany).mockResolvedValueOnce([imageRow] as never)

    const response = await apiRequest('/v1/users/me/export?format=json', { token })

    expect(response.status).toBe(200)
    const body = (await response.json()) as {
      images: {
        id: string
        hash: string
        mime: string
        urls: { sm: string; md: string; lg: string }
        fileKey?: unknown
      }[]
    }
    expect(body).toHaveProperty('images')
    expect(body.images).toHaveLength(1)
    expect(body.images[0]?.id).toBe(imageRow.id)
    expect(body.images[0]?.hash).toBe(imageRow.hash)
    expect(body.images[0]?.urls.sm).toContain('-300.webp')
    expect(body.images[0]?.urls.md).toContain('-800.webp')
    expect(body.images[0]?.urls.lg).toContain('-1600.webp')
    expect(body.images[0]).not.toHaveProperty('fileKey')
    expect(body.images[0]).not.toHaveProperty('uploadedBy')
  })

  it('returns an empty images array when the user has uploaded none', async () => {
    const token = await generateTestToken(SAFE_USER.id)
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(SAFE_USER)
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(SAFE_USER)

    vi.mocked(db.query.images.findMany).mockResolvedValueOnce([] as never)

    const response = await apiRequest('/v1/users/me/export?format=json', { token })

    expect(response.status).toBe(200)
    const body = (await response.json()) as { images: unknown[] }
    expect(body.images).toEqual([])
  })

  it('registers images.csv with the exact allow-list required by RGPD', () => {
    const imagesDescriptor = EXPORT_ENTITY_REGISTRY.find(
      (descriptor) => descriptor.filename === 'images.csv',
    )
    expect(imagesDescriptor).toBeDefined()
    expect(imagesDescriptor?.columns).toEqual([
      'id',
      'hash',
      'mime',
      'sizeBytes',
      'width',
      'height',
      'createdAt',
      'urlSm',
      'urlMd',
      'urlLg',
    ])
    expect(imagesDescriptor?.columns).not.toContain('fileKey')
    expect(imagesDescriptor?.columns).not.toContain('uploadedBy')
    expect(imagesDescriptor?.columns).not.toContain('urls')
  })

  describe('list item customName and customUrl', () => {
    const CUSTOM_NAME = 'Grandma birthday gift'
    const CUSTOM_URL = 'https://tiny-shop.example/product/42?ref=newsletter'
    const LIST_ITEM_ROW = {
      id: '00000000-0000-0000-0000-00000000e001',
      listId: '00000000-0000-0000-0000-00000000e101',
      itemId: '00000000-0000-0000-0000-00000000e201',
      quantityDesired: 1,
      quantityReservedTotal: 0,
      sortOrder: null,
      creatorNote: null,
      customName: CUSTOM_NAME,
      customUrl: CUSTOM_URL,
      addedByUserId: SAFE_USER.id,
      createdAt: new Date('2024-01-01'),
      updatedAt: new Date('2024-01-01'),
    }
    const LIST_ITEM_EXPORT_KEYS = [
      'id',
      'listId',
      'itemId',
      'quantityDesired',
      'quantityReservedTotal',
      'itemStatus',
      'sortOrder',
      'creatorNote',
      'customName',
      'customUrl',
      'isAddedByMe',
      'createdAt',
      'updatedAt',
    ]

    function findDescriptor(filename: string): ExportEntityDescriptor | undefined {
      return EXPORT_ENTITY_REGISTRY.find((descriptor) => descriptor.filename === filename)
    }

    function buildReservationExportRow(customName: string | null): object {
      return {
        id: '00000000-0000-0000-0000-00000000e301',
        listItemId: LIST_ITEM_ROW.id,
        userId: SAFE_USER.id,
        quantityBooked: 1,
        createdAt: new Date('2024-05-01'),
        listItem: {
          ...LIST_ITEM_ROW,
          customName,
          list: { title: 'Wedding list' },
          item: { name: 'Fancy vase' },
        },
      }
    }

    it('registers list-items.csv with the exact allow-list, including customName and customUrl', () => {
      expect(findDescriptor('list-items.csv')?.columns).toEqual(LIST_ITEM_EXPORT_KEYS)
    })

    it('registers items.csv with the exact allow-list, including the submitted gtin', () => {
      expect(findDescriptor('items.csv')?.columns).toEqual([
        'id',
        'name',
        'description',
        'gtin',
        'imageId',
        'createdAt',
        'updatedAt',
      ])
    })

    it('maps customName and customUrl into list-items.csv rows without any extra column', async () => {
      vi.mocked(db.query.listItems.findMany).mockResolvedValueOnce([LIST_ITEM_ROW] as never)

      const rows = await findDescriptor('list-items.csv')?.fetchRows(SAFE_USER.id)

      expect(rows).toHaveLength(1)
      expect(rows?.[0]).toMatchObject({
        id: LIST_ITEM_ROW.id,
        customName: CUSTOM_NAME,
        customUrl: CUSTOM_URL,
      })
      expect(Object.keys(rows?.[0] ?? {}).sort()).toEqual([...LIST_ITEM_EXPORT_KEYS].sort())
    })

    it('exports whether the requester added each list item, never another member id', async () => {
      const otherMemberId = '00000000-0000-0000-0000-00000000e999'
      const listItemRows = [
        LIST_ITEM_ROW,
        { ...LIST_ITEM_ROW, addedByUserId: otherMemberId },
        { ...LIST_ITEM_ROW, addedByUserId: null },
      ]
      vi.mocked(db.query.listItems.findMany).mockResolvedValueOnce(listItemRows)
      const rows = await findDescriptor('list-items.csv')?.fetchRows(SAFE_USER.id)
      expect(rows?.map((row) => (row as { isAddedByMe: boolean }).isAddedByMe)).toEqual([
        true,
        false,
        false,
      ])

      const token = await generateTestToken(SAFE_USER.id)
      vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(SAFE_USER)
      vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(SAFE_USER)
      vi.mocked(db.query.listItems.findMany).mockResolvedValueOnce(listItemRows)
      const response = await apiRequest('/v1/users/me/export?format=json', { token })
      const text = await response.text()
      const body = JSON.parse(text) as { listItems: { isAddedByMe: boolean }[] }
      expect(body.listItems.map((listItem) => listItem.isAddedByMe)).toEqual([true, false, false])
      expect(text).not.toContain(otherMemberId)
      expect(text).not.toContain('addedByUserId')
    })

    it('also exports the list items the user added to a list they no longer contribute to', async () => {
      await findDescriptor('list-items.csv')?.fetchRows(SAFE_USER.id)

      const exportQuery = vi.mocked(db.query.listItems.findMany).mock.calls[0]?.[0]
      const whereClause = new PgDialect().sqlToQuery(exportQuery?.where as SQL)
      expect(whereClause.sql).toContain('or "list_items"."added_by_user_id" = $')
      expect(whereClause.params).toContain(SAFE_USER.id)
    })

    it('exports quantityReservedTotal and the itemStatus computed from it, in CSV rows and JSON', async () => {
      const listItemRows = [
        { ...LIST_ITEM_ROW, quantityDesired: 2, quantityReservedTotal: 2 },
        { ...LIST_ITEM_ROW, quantityDesired: 2, quantityReservedTotal: 1 },
      ]
      const expected = [
        { quantityReservedTotal: 2, itemStatus: ItemStatuses.RESERVED },
        { quantityReservedTotal: 1, itemStatus: ItemStatuses.AVAILABLE },
      ]
      vi.mocked(db.query.listItems.findMany).mockResolvedValueOnce(listItemRows)
      const rows = await findDescriptor('list-items.csv')?.fetchRows(SAFE_USER.id)
      expect(rows).toMatchObject(expected)
      expect(vi.mocked(db.query.listItems.findMany).mock.calls[0]?.[0]?.extras).toBe(
        reservedTotalExtras,
      )

      const token = await generateTestToken(SAFE_USER.id)
      vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(SAFE_USER)
      vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(SAFE_USER)
      vi.mocked(db.query.listItems.findMany).mockResolvedValueOnce(listItemRows)
      const response = await apiRequest('/v1/users/me/export?format=json', { token })
      const body = (await response.json()) as { listItems: Record<string, unknown>[] }
      expect(response.status).toBe(200)
      expect(body.listItems).toMatchObject(expected)
    })

    it('includes customName in the JSON export listItems', async () => {
      const token = await generateTestToken(SAFE_USER.id)
      vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(SAFE_USER)
      vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(SAFE_USER)
      vi.mocked(db.query.listItems.findMany).mockResolvedValueOnce([
        LIST_ITEM_ROW,
        { ...LIST_ITEM_ROW, customName: null },
      ] as never)

      const response = await apiRequest('/v1/users/me/export?format=json', { token })

      expect(response.status).toBe(200)
      const body = (await response.json()) as { listItems: Record<string, unknown>[] }
      expect(body.listItems.map((listItem) => listItem.customName)).toEqual([CUSTOM_NAME, null])
      expect(Object.keys(body.listItems[0] ?? {}).sort()).toEqual([...LIST_ITEM_EXPORT_KEYS].sort())
    })

    it('includes customUrl in the JSON export listItems', async () => {
      const token = await generateTestToken(SAFE_USER.id)
      vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(SAFE_USER)
      vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(SAFE_USER)
      vi.mocked(db.query.listItems.findMany).mockResolvedValueOnce([
        LIST_ITEM_ROW,
        { ...LIST_ITEM_ROW, customUrl: null },
      ] as never)

      const response = await apiRequest('/v1/users/me/export?format=json', { token })

      expect(response.status).toBe(200)
      const body = (await response.json()) as { listItems: Record<string, unknown>[] }
      expect(body.listItems.map((listItem) => listItem.customUrl)).toEqual([CUSTOM_URL, null])
      expect(Object.keys(body.listItems[1] ?? {}).sort()).toEqual([...LIST_ITEM_EXPORT_KEYS].sort())
    })

    it.each([
      [CUSTOM_NAME, CUSTOM_NAME],
      [null, 'Fancy vase'],
    ])(
      'resolves the reservation itemName from customName %j in the JSON export',
      async (customName, expectedItemName) => {
        const token = await generateTestToken(SAFE_USER.id)
        vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(SAFE_USER)
        vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(SAFE_USER)
        vi.mocked(db.query.reservations.findMany).mockResolvedValueOnce([
          buildReservationExportRow(customName),
        ] as never)

        const response = await apiRequest('/v1/users/me/export?format=json', { token })

        expect(response.status).toBe(200)
        const body = (await response.json()) as { reservations: { itemName: string }[] }
        expect(body.reservations[0]?.itemName).toBe(expectedItemName)
      },
    )

    it('resolves the reservation itemName from customName in my_reservations.csv rows', async () => {
      vi.mocked(db.query.reservations.findMany).mockResolvedValueOnce([
        buildReservationExportRow(CUSTOM_NAME),
      ] as never)

      const rows = await findDescriptor('my_reservations.csv')?.fetchRows(SAFE_USER.id)

      expect(rows).toHaveLength(1)
      expect(rows?.[0]).toMatchObject({ itemName: CUSTOM_NAME })
    })
  })

  it('registers my_reservations.csv with the exact allow-list required by RGPD', () => {
    const reservationsDescriptor = EXPORT_ENTITY_REGISTRY.find(
      (descriptor) => descriptor.filename === 'my_reservations.csv',
    )
    expect(reservationsDescriptor).toBeDefined()
    expect(reservationsDescriptor?.columns).toEqual([
      'reservationId',
      'listItemId',
      'listTitle',
      'itemName',
      'quantityBooked',
      'createdAt',
    ])
  })

  it('returns an empty reservations array when the user has booked nothing', async () => {
    const token = await generateTestToken(SAFE_USER.id)
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(SAFE_USER)
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(SAFE_USER)
    vi.mocked(db.query.reservations.findMany).mockResolvedValueOnce([])

    const response = await apiRequest('/v1/users/me/export?format=json', { token })

    expect(response.status).toBe(200)
    const body = (await response.json()) as { reservations: unknown[] }
    expect(body.reservations).toEqual([])
  })

  it('includes a reservations key in the JSON export payload with a single reservation', async () => {
    const token = await generateTestToken(SAFE_USER.id)
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(SAFE_USER)
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(SAFE_USER)

    const reservationRow = {
      id: '00000000-0000-0000-0000-00000000f001',
      listItemId: '00000000-0000-0000-0000-00000000f101',
      userId: SAFE_USER.id,
      quantityBooked: 2,
      createdAt: new Date('2024-05-01'),
      listItem: {
        list: { title: 'Wedding list' },
        item: { name: 'Fancy vase' },
      },
    }

    vi.mocked(db.query.reservations.findMany).mockResolvedValueOnce([reservationRow] as never)

    const response = await apiRequest('/v1/users/me/export?format=json', { token })

    expect(response.status).toBe(200)
    const body = (await response.json()) as {
      reservations: {
        reservationId: string
        listItemId: string
        listTitle: string
        itemName: string
        quantityBooked: number
      }[]
    }
    expect(body).toHaveProperty('reservations')
    expect(body.reservations).toHaveLength(1)
    expect(body.reservations[0]?.reservationId).toBe(reservationRow.id)
    expect(body.reservations[0]?.listTitle).toBe('Wedding list')
    expect(body.reservations[0]?.itemName).toBe('Fancy vase')
    expect(body.reservations[0]?.quantityBooked).toBe(2)
  })

  it('includes a reservations key in the JSON export payload with multiple reservations', async () => {
    const token = await generateTestToken(SAFE_USER.id)
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(SAFE_USER)
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(SAFE_USER)

    const rows = [
      {
        id: '00000000-0000-0000-0000-00000000f201',
        listItemId: '00000000-0000-0000-0000-00000000f301',
        userId: SAFE_USER.id,
        quantityBooked: 1,
        createdAt: new Date('2024-05-10'),
        listItem: {
          list: { title: 'List A' },
          item: { name: 'Item A' },
        },
      },
      {
        id: '00000000-0000-0000-0000-00000000f202',
        listItemId: '00000000-0000-0000-0000-00000000f302',
        userId: SAFE_USER.id,
        quantityBooked: 3,
        createdAt: new Date('2024-05-11'),
        listItem: {
          list: { title: 'List B' },
          item: { name: 'Item B' },
        },
      },
    ]

    vi.mocked(db.query.reservations.findMany).mockResolvedValueOnce(rows as never)

    const response = await apiRequest('/v1/users/me/export?format=json', { token })

    expect(response.status).toBe(200)
    const body = (await response.json()) as { reservations: { reservationId: string }[] }
    expect(body.reservations).toHaveLength(2)
    expect(body.reservations.map((row) => row.reservationId)).toEqual([rows[0]?.id, rows[1]?.id])
  })

  it('scopes the reservations export to the caller user_id so anonymous and proxy rows never leak', async () => {
    const token = await generateTestToken(SAFE_USER.id)
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(SAFE_USER)
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(SAFE_USER)
    vi.mocked(db.query.reservations.findMany).mockResolvedValueOnce([])

    await apiRequest('/v1/users/me/export?format=json', { token })

    const exportQuery = vi.mocked(db.query.reservations.findMany).mock.calls[0]?.[0]
    const whereClause = new PgDialect().sqlToQuery(exportQuery?.where as SQL)
    expect(whereClause.sql).toBe('"reservations"."user_id" = $1')
    expect(whereClause.params).toEqual([SAFE_USER.id])
  })

  it('never serialises reserver identity or the anonymous token hash in the reservations export', async () => {
    const token = await generateTestToken(SAFE_USER.id)
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(SAFE_USER)
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(SAFE_USER)
    vi.mocked(db.query.reservations.findMany).mockResolvedValueOnce([
      {
        id: '00000000-0000-0000-0000-00000000f401',
        listItemId: '00000000-0000-0000-0000-00000000f501',
        userId: SAFE_USER.id,
        reserverName: 'Leaky Name',
        reserverEmail: 'leaky@example.com',
        anonymousTokenHash: 'a'.repeat(64),
        reserverLocale: null,
        quantityBooked: 1,
        createdAt: new Date('2024-05-12'),
        listItem: { list: { title: 'List C' }, item: { name: 'Item C' } },
      },
    ] as never)

    const response = await apiRequest('/v1/users/me/export?format=json', { token })

    const rawBody = await response.text()
    expect(response.status).toBe(200)
    expect(rawBody).not.toContain('Leaky Name')
    expect(rawBody).not.toContain('leaky@example.com')
    expect(rawBody).not.toContain('a'.repeat(64))
  })

  it('fetches uploader-scoped images for RGPD', async () => {
    const imagesDescriptor = EXPORT_ENTITY_REGISTRY.find(
      (descriptor) => descriptor.filename === 'images.csv',
    )
    const row = {
      id: '00000000-0000-0000-0000-00000000e002',
      hash: 'b'.repeat(64),
      fileKey: 'bb/bb/' + 'b'.repeat(64),
      mime: 'image/jpeg',
      sizeBytes: 2048,
      width: 1024,
      height: 768,
      uploadedBy: SAFE_USER.id,
      createdAt: new Date('2024-04-02'),
      updatedAt: new Date('2024-04-02'),
    }

    vi.mocked(db.query.images.findMany).mockResolvedValueOnce([row] as never)

    expect(imagesDescriptor).toBeDefined()
    const rows = await (
      imagesDescriptor as { fetchRows: (userId: string) => Promise<object[]> }
    ).fetchRows(SAFE_USER.id)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({
      id: row.id,
      hash: row.hash,
      mime: 'image/jpeg',
      sizeBytes: 2048,
    })
    expect(rows[0]).toHaveProperty('urlSm')
    expect(rows[0]).toHaveProperty('urlMd')
    expect(rows[0]).toHaveProperty('urlLg')
    expect(rows[0]).not.toHaveProperty('urls')
    expect(rows[0]).not.toHaveProperty('fileKey')
    expect(rows[0]).not.toHaveProperty('uploadedBy')
  })
})

const OTHER_USER_ID = '00000000-0000-0000-0000-000000000099'
const RESERVATION_LIST_ID = '00000000-0000-0000-0000-00000001a001'
const RESERVATION_LIST_ITEM_ID = '00000000-0000-0000-0000-00000001b001'
const RESERVATION_ID = '00000000-0000-0000-0000-00000001c001'

const RESERVATION_ITEM_SOURCE_ID = '00000000-0000-0000-0000-00000001b300'
const RESERVATION_CATEGORY_ID = '00000000-0000-0000-0000-00000001b400'
const RESERVATION_OCCASION_TYPE_ID = '00000000-0000-0000-0000-00000001b500'

const RESERVATION_PROFILE_ROW = {
  id: RESERVATION_ID,
  listItemId: RESERVATION_LIST_ITEM_ID,
  userId: SAFE_USER.id,
  quantityBooked: 2,
  createdAt: new Date('2024-05-01'),
  listItem: {
    id: RESERVATION_LIST_ITEM_ID,
    listId: RESERVATION_LIST_ID,
    itemId: '00000000-0000-0000-0000-00000001b100',
    quantityDesired: 3,
    sortOrder: null,
    creatorNote: null,
    customName: null,
    customUrl: null,
    createdAt: new Date('2024-04-01'),
    updatedAt: new Date('2024-04-01'),
    item: {
      id: '00000000-0000-0000-0000-00000001b100',
      name: 'Fancy vase',
      description: null,
      imageId: '00000000-0000-0000-0000-00000001b200',
      createdByUserId: null,
      createdAt: new Date('2024-04-01'),
      updatedAt: new Date('2024-04-01'),
      sources: [
        {
          id: RESERVATION_ITEM_SOURCE_ID,
          itemId: '00000000-0000-0000-0000-00000001b100',
          shopId: null,
          shop: null,
          sourceUrl: 'https://shop.example/vase',
          originalUrl: 'https://shop.example/vase',
          affiliateUrl: null,
          createdByUserId: null,
          price: '39.90',
          currency: 'EUR',
          createdAt: new Date('2024-04-01'),
          updatedAt: new Date('2024-04-01'),
        },
      ],
      itemCategories: [
        {
          itemId: '00000000-0000-0000-0000-00000001b100',
          categoryId: RESERVATION_CATEGORY_ID,
          createdAt: new Date('2024-04-01'),
          updatedAt: new Date('2024-04-01'),
          category: {
            id: RESERVATION_CATEGORY_ID,
            parentId: null,
            slug: 'home',
            depth: 0,
            createdAt: new Date('2024-01-01'),
            updatedAt: new Date('2024-01-01'),
            translations: [
              { categoryId: RESERVATION_CATEGORY_ID, locale: 'en' as const, name: 'Home' },
              { categoryId: RESERVATION_CATEGORY_ID, locale: 'fr' as const, name: 'Maison' },
            ],
          },
        },
      ],
    },
    list: {
      id: RESERVATION_LIST_ID,
      occasionTypeId: RESERVATION_OCCASION_TYPE_ID,
      eventDate: null,
      title: 'Birthday',
      slug: 'birthday',
      description: null,
      visibility: 'public' as const,
      isInspiration: false,
      personalNote: null,
      createdAt: new Date('2024-01-01'),
      updatedAt: new Date('2024-01-01'),
      listUsers: [
        {
          id: '00000000-0000-0000-0000-00000001d001',
          listId: RESERVATION_LIST_ID,
          userId: OTHER_USER_ID,
          invitedEmail: null,
          role: 'owner' as const,
          inviteStatus: 'accepted' as const,
          inviteToken: null,
          inviteTokenExpiresAt: null,
          acceptedAt: new Date('2024-01-01'),
          createdAt: new Date('2024-01-01'),
          updatedAt: new Date('2024-01-01'),
          user: { ...SAFE_USER, id: OTHER_USER_ID, username: 'owner-user' },
        },
      ],
    },
  },
}

/**
 * listMyReservations builds two subqueries (feeding inArray) and one real
 * count aggregate — three db.select() calls total, in an interleaved order
 * driven by JS argument-evaluation (count aggregate is #2, not #3).
 *
 * We dodge the ordering trap by returning a universal chain from every
 * db.select() call. The chain is both a drizzle-shaped chain (for the
 * subqueries fed to inArray) and a thenable (for the awaited count
 * aggregate — `await db.select(...).from(...).where(...)` resolves to
 * `[{ count: total }]`).
 */
function mockMyReservationsCountChain(total: number): void {
  const chain = {} as Record<string, unknown>
  chain.from = vi.fn().mockReturnValue(chain)
  chain.innerJoin = vi.fn().mockReturnValue(chain)
  chain.where = vi.fn().mockReturnValue(chain)
  chain.then = (resolve: (value: { count: number }[]) => unknown): unknown =>
    Promise.resolve([{ count: total }]).then(resolve)
  vi.mocked(db.select).mockReturnValue(chain as never)
}

describe('GET /v1/users/me/reservations', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(db.query.accessTokens.findFirst).mockResolvedValue(ACCESS_TOKEN_ENTRY)
  })

  it('returns 200 with an empty page when the caller has no reservations', async () => {
    const token = await generateTestToken(SAFE_USER.id)
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(SAFE_USER)
    vi.mocked(db.query.reservations.findMany).mockResolvedValueOnce([])
    mockMyReservationsCountChain(0)

    const response = await apiRequest('/v1/users/me/reservations', { token })

    const body = (await response.json()) as {
      items: unknown[]
      pagination: { total: number; page: number; limit: number }
    }
    expect(response.status).toBe(200)
    expect(body.items).toEqual([])
    expect(body.pagination.total).toBe(0)
    expect(body.pagination.page).toBe(1)
  })

  it('returns 200 with a hydrated entry for a single reservation', async () => {
    const token = await generateTestToken(SAFE_USER.id)
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(SAFE_USER)
    vi.mocked(db.query.reservations.findMany).mockResolvedValueOnce([
      RESERVATION_PROFILE_ROW,
    ] as never)
    mockMyReservationsCountChain(1)

    const response = await apiRequest('/v1/users/me/reservations', { token })

    const body = (await response.json()) as {
      items: {
        reservation: { id: string; quantityBooked: number; createdAt: string }
        listItem: { id: string; name: string; quantityDesired: number; imageId: string | null }
        list: { id: string; slug: string; title: string; ownerDisplayName: string | null }
      }[]
      pagination: { total: number }
    }
    usersListReservationsResponseSchema.parse(body)
    expect(response.status).toBe(200)
    expect(body.pagination.total).toBe(1)
    expect(body.items).toHaveLength(1)
    expect(body.items[0]?.reservation.id).toBe(RESERVATION_ID)
    expect(body.items[0]?.reservation.quantityBooked).toBe(2)
    expect(body.items[0]?.listItem.id).toBe(RESERVATION_LIST_ITEM_ID)
    expect(body.items[0]?.listItem.name).toBe('Fancy vase')
    expect(body.items[0]?.listItem.quantityDesired).toBe(3)
    expect(body.items[0]?.listItem.imageId).toBe('00000000-0000-0000-0000-00000001b200')
    expect(body.items[0]?.list.id).toBe(RESERVATION_LIST_ID)
    expect(body.items[0]?.list.slug).toBe('birthday')
    expect(body.items[0]?.list.title).toBe('Birthday')
    expect(body.items[0]?.list.ownerDisplayName).toBe('owner-user')
  })

  it('returns the shop sources, the categories in the request locale and the list occasion', async () => {
    const token = await generateTestToken(SAFE_USER.id)
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(SAFE_USER)
    vi.mocked(db.query.reservations.findMany).mockResolvedValueOnce([
      RESERVATION_PROFILE_ROW,
    ] as never)
    mockMyReservationsCountChain(1)

    const response = await apiRequest('/v1/users/me/reservations', {
      token,
      headers: { 'Accept-Language': 'fr' },
    })

    const body = usersListReservationsResponseSchema.parse(await response.json())
    expect(response.status).toBe(200)
    expect(body.items[0]?.listItem.sources).toEqual([
      expect.objectContaining({
        id: RESERVATION_ITEM_SOURCE_ID,
        sourceUrl: 'https://shop.example/vase',
        price: '39.90',
        currency: 'EUR',
        shop: null,
      }),
    ])
    expect(body.items[0]?.listItem.categories).toEqual([
      expect.objectContaining({ id: RESERVATION_CATEGORY_ID, slug: 'home', name: 'Maison' }),
    ])
    expect(body.items[0]?.list.occasionTypeId).toBe(RESERVATION_OCCASION_TYPE_ID)
  })

  it('returns the list eventDate as an ISO date, and null when the list has no date', async () => {
    const token = await generateTestToken(SAFE_USER.id)
    const datedListRow = {
      ...RESERVATION_PROFILE_ROW,
      id: '00000000-0000-0000-0000-00000001c003',
      listItem: {
        ...RESERVATION_PROFILE_ROW.listItem,
        list: {
          ...RESERVATION_PROFILE_ROW.listItem.list,
          id: '00000000-0000-0000-0000-00000001a003',
          eventDate: '2026-12-25',
        },
      },
    }
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(SAFE_USER)
    vi.mocked(db.query.reservations.findMany).mockResolvedValueOnce([
      datedListRow,
      RESERVATION_PROFILE_ROW,
    ] as never)
    mockMyReservationsCountChain(2)

    const response = await apiRequest('/v1/users/me/reservations', { token })

    const body = usersListReservationsResponseSchema.parse(await response.json())
    expect(response.status).toBe(200)
    expect(body.items.map((entry) => entry.list.eventDate)).toEqual(['2026-12-25', null])
  })

  it('returns the list item customName as the reservation listItem name when set', async () => {
    const token = await generateTestToken(SAFE_USER.id)
    const customNamedRow = {
      ...RESERVATION_PROFILE_ROW,
      listItem: { ...RESERVATION_PROFILE_ROW.listItem, customName: 'The blue vase' },
    }
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(SAFE_USER)
    vi.mocked(db.query.reservations.findMany).mockResolvedValueOnce([customNamedRow] as never)
    mockMyReservationsCountChain(1)

    const response = await apiRequest('/v1/users/me/reservations', { token })

    const body = usersListReservationsResponseSchema.parse(await response.json())
    expect(response.status).toBe(200)
    expect(body.items[0]?.listItem.name).toBe('The blue vase')
  })

  it('returns 200 with multiple reservations spanning several lists', async () => {
    const token = await generateTestToken(SAFE_USER.id)
    const secondRow = {
      ...RESERVATION_PROFILE_ROW,
      id: '00000000-0000-0000-0000-00000001c002',
      createdAt: new Date('2024-06-01'),
      listItem: {
        ...RESERVATION_PROFILE_ROW.listItem,
        id: '00000000-0000-0000-0000-00000001b002',
        item: {
          ...RESERVATION_PROFILE_ROW.listItem.item,
          name: 'Other item',
          imageId: null,
        },
        list: {
          ...RESERVATION_PROFILE_ROW.listItem.list,
          id: '00000000-0000-0000-0000-00000001a002',
          slug: 'wedding',
          title: 'Wedding',
        },
      },
    }
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(SAFE_USER)
    vi.mocked(db.query.reservations.findMany).mockResolvedValueOnce([
      RESERVATION_PROFILE_ROW,
      secondRow,
    ] as never)
    mockMyReservationsCountChain(2)

    const response = await apiRequest('/v1/users/me/reservations', { token })

    const body = (await response.json()) as {
      items: { list: { slug: string }; listItem: { imageId: string | null } }[]
      pagination: { total: number }
    }
    expect(response.status).toBe(200)
    expect(body.pagination.total).toBe(2)
    expect(body.items).toHaveLength(2)
    expect(body.items.map((row) => row.list.slug)).toEqual(['birthday', 'wedding'])
    expect(body.items[1]?.listItem.imageId).toBeNull()
  })

  it('surfaces ownerDisplayName as null when the owner is anonymized (user.username = null)', async () => {
    const token = await generateTestToken(SAFE_USER.id)
    const anonymizedOwnerRow = {
      ...RESERVATION_PROFILE_ROW,
      listItem: {
        ...RESERVATION_PROFILE_ROW.listItem,
        list: {
          ...RESERVATION_PROFILE_ROW.listItem.list,
          listUsers: [
            {
              ...RESERVATION_PROFILE_ROW.listItem.list.listUsers[0],
              user: { ...SAFE_USER, id: OTHER_USER_ID, username: null },
            },
          ],
        },
      },
    }
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(SAFE_USER)
    vi.mocked(db.query.reservations.findMany).mockResolvedValueOnce([anonymizedOwnerRow] as never)
    mockMyReservationsCountChain(1)

    const response = await apiRequest('/v1/users/me/reservations', { token })

    const body = (await response.json()) as {
      items: { list: { ownerDisplayName: string | null } }[]
    }
    expect(response.status).toBe(200)
    expect(body.items[0]?.list.ownerDisplayName).toBeNull()
  })

  it('passes pagination params to the repository (limit=5, page=2 → offset=5)', async () => {
    const token = await generateTestToken(SAFE_USER.id)
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(SAFE_USER)
    vi.mocked(db.query.reservations.findMany).mockResolvedValueOnce([])
    mockMyReservationsCountChain(0)

    const response = await apiRequest('/v1/users/me/reservations?page=2&limit=5', { token })

    expect(response.status).toBe(200)
    const findManyArgs = vi.mocked(db.query.reservations.findMany).mock.calls[0]?.[0]
    expect(findManyArgs?.limit).toBe(5)
    expect(findManyArgs?.offset).toBe(5)
  })

  it('issues a single findMany query (no N+1 for listItem / list / owner)', async () => {
    const token = await generateTestToken(SAFE_USER.id)
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(SAFE_USER)
    vi.mocked(db.query.reservations.findMany).mockResolvedValueOnce([
      RESERVATION_PROFILE_ROW,
    ] as never)
    mockMyReservationsCountChain(1)

    await apiRequest('/v1/users/me/reservations', { token })

    expect(vi.mocked(db.query.reservations.findMany)).toHaveBeenCalledTimes(1)
    expect(vi.mocked(db.query.listItems.findMany)).not.toHaveBeenCalled()
    expect(vi.mocked(db.query.lists.findMany)).not.toHaveBeenCalled()
    expect(vi.mocked(db.query.users.findMany)).not.toHaveBeenCalled()
  })

  it('accepts sort=quantityBooked:asc and passes an orderBy clause to the repository', async () => {
    const token = await generateTestToken(SAFE_USER.id)
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(SAFE_USER)
    vi.mocked(db.query.reservations.findMany).mockResolvedValueOnce([])
    mockMyReservationsCountChain(0)

    const response = await apiRequest('/v1/users/me/reservations?sort=quantityBooked:asc', {
      token,
    })

    expect(response.status).toBe(200)
    const findManyArgs = vi.mocked(db.query.reservations.findMany).mock.calls[0]?.[0]
    expect(findManyArgs?.orderBy).toBeDefined()
  })

  it('scopes the query to the caller — the repository where clause includes the auth user id', async () => {
    const token = await generateTestToken(SAFE_USER.id)
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(SAFE_USER)
    vi.mocked(db.query.reservations.findMany).mockResolvedValueOnce([])
    mockMyReservationsCountChain(0)

    await apiRequest('/v1/users/me/reservations', { token })

    expect(vi.mocked(db.query.reservations.findMany)).toHaveBeenCalledTimes(1)
    const findManyArgs = vi.mocked(db.query.reservations.findMany).mock.calls[0]?.[0]
    expect(findManyArgs?.where).toBeDefined()
  })

  it('returns 422 when sort field is not whitelisted', async () => {
    const token = await generateTestToken(SAFE_USER.id)
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(SAFE_USER)

    const response = await apiRequest('/v1/users/me/reservations?sort=unknown:asc', { token })
    expect(response.status).toBe(422)
  })

  it('returns 401 when no authorization header is provided', async () => {
    const response = await apiRequest('/v1/users/me/reservations')
    expect(response.status).toBe(401)
  })
})

describe('RGPD export — item images uploaded via /items', () => {
  const ITEM_IMAGE_ROW = {
    id: '00000000-0000-0000-0000-00000000f001',
    hash: 'f'.repeat(64),
    fileKey: 'ff/ff/' + 'f'.repeat(64),
    mime: 'image/png',
    sizeBytes: 2048,
    width: 800,
    height: 600,
    uploadedBy: SAFE_USER.id,
    createdAt: new Date('2024-06-01'),
    updatedAt: new Date('2024-06-01'),
  }

  const ITEM_WITH_UPLOADED_IMAGE = {
    id: '00000000-0000-0000-0000-00000000f010',
    name: 'Item with uploaded image',
    description: null,
    imageId: ITEM_IMAGE_ROW.id,
    createdByUserId: SAFE_USER.id,
    createdAt: new Date('2024-06-01'),
    updatedAt: new Date('2024-06-01'),
  }

  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(db.query.accessTokens.findFirst).mockResolvedValue(ACCESS_TOKEN_ENTRY)
    vi.mocked(db.query.items.findMany).mockResolvedValue([ITEM_WITH_UPLOADED_IMAGE] as never)
    vi.mocked(db.query.images.findMany).mockResolvedValue([ITEM_IMAGE_ROW] as never)
  })

  it('lists the item image in the JSON images section, referenced by items[].imageId', async () => {
    const token = await generateTestToken(SAFE_USER.id)
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(SAFE_USER)
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(SAFE_USER)

    const response = await apiRequest('/v1/users/me/export?format=json', { token })

    expect(response.status).toBe(200)
    const body = (await response.json()) as {
      items: { id: string; imageId: string | null }[]
      images: { id: string }[]
    }
    const exportedItem = body.items.find((item) => item.id === ITEM_WITH_UPLOADED_IMAGE.id)
    expect(exportedItem?.imageId).toBe(ITEM_IMAGE_ROW.id)
    expect(body.images.map((image) => image.id)).toContain(ITEM_IMAGE_ROW.id)
    const serialized = JSON.stringify(body)
    expect(serialized).not.toContain('fileKey')
    expect(serialized).not.toContain(env.UPLOADS_DIR)
  })

  it('references the images.csv row from the items.csv imageId column without leaking storage paths', async () => {
    const itemsDescriptor = EXPORT_ENTITY_REGISTRY.find(
      (descriptor) => descriptor.filename === 'items.csv',
    )
    const imagesDescriptor = EXPORT_ENTITY_REGISTRY.find(
      (descriptor) => descriptor.filename === 'images.csv',
    )

    const itemRows = (await itemsDescriptor?.fetchRows(SAFE_USER.id)) ?? []
    const imageRows = (await imagesDescriptor?.fetchRows(SAFE_USER.id)) ?? []

    expect(itemsDescriptor?.columns).toContain('imageId')
    expect(itemRows[0]).toMatchObject({ imageId: ITEM_IMAGE_ROW.id })
    expect(imageRows[0]).toMatchObject({ id: ITEM_IMAGE_ROW.id })
    expect(imageRows[0]).not.toHaveProperty('fileKey')
    expect(imagesDescriptor?.columns).not.toContain('fileKey')
  })
})

describe('PATCH /v1/users/me — multipart guards', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(db.query.accessTokens.findFirst).mockResolvedValue(ACCESS_TOKEN_ENTRY)
  })

  it('returns 422 issues in the {path, message, code} shape', async () => {
    const token = await generateTestToken(SAFE_USER.id)
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(SAFE_USER)

    const response = await apiRequest('/v1/users/me', {
      method: 'PATCH',
      token,
      body: { isMarketingOptedIn: 'yes' },
    })

    const body = (await response.json()) as {
      metadata: { issues: { path: string; message: string; code: string }[] }
    }
    expect(response.status).toBe(422)
    expect(body.metadata.issues[0]).toEqual({
      path: 'isMarketingOptedIn',
      message: expect.any(String) as string,
      code: 'invalid_type',
    })
  })

  it('returns 413 PAYLOAD_TOO_LARGE when the multipart body exceeds the upload body limit', async () => {
    const token = await generateTestToken(SAFE_USER.id)
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(SAFE_USER)
    const oversized = Buffer.alloc(env.UPLOADS_MAX_SIZE_BYTES + UPLOAD_BODY_LIMIT_OVERFLOW_BYTES)

    const response = await apiMultipartRequest('/v1/users/me', {
      method: 'PATCH',
      token,
      image: { buffer: oversized },
    })

    const body = (await response.json()) as { code: string }
    expect(response.status).toBe(413)
    expect(body.code).toBe('PAYLOAD_TOO_LARGE')
    expect(vi.mocked(db.update)).not.toHaveBeenCalled()
  })

  it('returns 422 IMAGE_AND_CLEAR_CONFLICT when an avatar and clearAvatar=true are both sent', async () => {
    const token = await generateTestToken(SAFE_USER.id)
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(SAFE_USER)

    const response = await apiMultipartRequest('/v1/users/me', {
      method: 'PATCH',
      token,
      fields: { clearAvatar: 'true' },
      image: { buffer: Buffer.from([0x89, 0x50, 0x4e, 0x47]) },
    })

    const body = (await response.json()) as { code: string }
    expect(response.status).toBe(422)
    expect(body.code).toBe('IMAGE_AND_CLEAR_CONFLICT')
    expect(vi.mocked(db.update)).not.toHaveBeenCalled()
  })
})

describe('GET /v1/users/me/export — reports', () => {
  const REPORT_ROW = {
    id: '00000000-0000-0000-0000-00000000e001',
    userId: SAFE_USER.id,
    targetType: 'item' as const,
    targetId: '00000000-0000-0000-0000-00000000e101',
    targetSnapshot: { name: 'Snapshot that must stay internal' },
    targetImageId: '00000000-0000-0000-0000-00000000e201',
    reason: 'scam_fraud' as const,
    description: 'Links to a phishing shop',
    reportStatus: 'upheld' as const,
    adminNote: 'Internal moderation note',
    reviewedByUserId: '00000000-0000-0000-0000-00000000e301',
    reviewedAt: new Date('2024-07-02'),
    createdAt: new Date('2024-07-01'),
    updatedAt: new Date('2024-07-02'),
  }
  const EXPECTED_EXPORT_KEYS = [
    'id',
    'targetType',
    'targetId',
    'reason',
    'description',
    'status',
    'createdAt',
  ]

  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(db.query.accessTokens.findFirst).mockResolvedValue(ACCESS_TOKEN_ENTRY)
  })

  it('includes a reports key with the reports filed by the user, without moderation fields', async () => {
    const token = await generateTestToken(SAFE_USER.id)
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(SAFE_USER)
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(SAFE_USER)
    vi.mocked(db.query.reports.findMany).mockResolvedValueOnce([REPORT_ROW] as never)

    const response = await apiRequest('/v1/users/me/export?format=json', { token })

    expect(response.status).toBe(200)
    const body = (await response.json()) as { reports: Record<string, unknown>[] }
    expect(body.reports).toHaveLength(1)
    expect(Object.keys(body.reports[0] ?? {}).sort()).toEqual([...EXPECTED_EXPORT_KEYS].sort())
    expect(body.reports[0]).toMatchObject({
      id: REPORT_ROW.id,
      status: 'upheld',
      reason: 'scam_fraud',
    })
    const serialized = JSON.stringify(body.reports)
    expect(serialized).not.toContain('Internal moderation note')
    expect(serialized).not.toContain('Snapshot that must stay internal')
    expect(serialized).not.toContain(REPORT_ROW.reviewedByUserId)
  })

  it('scopes the reports export to reports filed by the caller and never selects moderation columns', async () => {
    const token = await generateTestToken(SAFE_USER.id)
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(SAFE_USER)
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(SAFE_USER)
    vi.mocked(db.query.reports.findMany).mockResolvedValueOnce([])

    await apiRequest('/v1/users/me/export?format=json', { token })

    const exportQuery = vi.mocked(db.query.reports.findMany).mock.calls[0]?.[0]
    const whereClause = new PgDialect().sqlToQuery(exportQuery?.where as SQL)
    expect(whereClause.sql).toBe('"reports"."user_id" = $1')
    expect(whereClause.params).toEqual([SAFE_USER.id])
    expect(exportQuery?.columns).not.toHaveProperty('adminNote')
    expect(exportQuery?.columns).not.toHaveProperty('targetSnapshot')
    expect(exportQuery?.columns).not.toHaveProperty('reviewedByUserId')
  })

  it('registers reports.csv with the exact allow-list required by RGPD', () => {
    const descriptor = EXPORT_ENTITY_REGISTRY.find((entry) => entry.filename === 'reports.csv')
    expect(descriptor?.columns).toEqual(EXPECTED_EXPORT_KEYS)
  })

  it('maps reports.csv rows through the allow-list mapper', async () => {
    const descriptor = EXPORT_ENTITY_REGISTRY.find((entry) => entry.filename === 'reports.csv')
    vi.mocked(db.query.reports.findMany).mockResolvedValueOnce([REPORT_ROW] as never)

    const rows = await (
      descriptor as { fetchRows: (userId: string) => Promise<object[]> }
    ).fetchRows(SAFE_USER.id)

    expect(rows).toEqual([
      {
        id: REPORT_ROW.id,
        targetType: 'item',
        targetId: REPORT_ROW.targetId,
        reason: 'scam_fraud',
        description: 'Links to a phishing shop',
        status: 'upheld',
        createdAt: REPORT_ROW.createdAt,
      },
    ])
  })
})

describe('GET /v1/users/me/export — item contributions', () => {
  const ITEM_ID = '00000000-0000-0000-0000-00000000f101'
  const CONTRIBUTION_ROW = {
    id: '00000000-0000-0000-0000-00000000f001',
    itemId: ITEM_ID,
    action: 'fill' as const,
    changes: { description: { from: null, to: 'Filled by the user' } },
    createdAt: new Date('2024-08-01'),
  }
  const EXPECTED_EXPORT_KEYS = ['id', 'itemId', 'action', 'changes', 'createdAt']

  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(db.query.accessTokens.findFirst).mockResolvedValue(ACCESS_TOKEN_ENTRY)
  })

  it('includes an itemContributions key with the contributions of the user, without user_id', async () => {
    const token = await generateTestToken(SAFE_USER.id)
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(SAFE_USER)
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(SAFE_USER)
    vi.mocked(db.query.itemContributions.findMany).mockResolvedValueOnce([
      CONTRIBUTION_ROW,
    ] as never)

    const response = await apiRequest('/v1/users/me/export?format=json', { token })

    expect(response.status).toBe(200)
    const body = (await response.json()) as { itemContributions: Record<string, unknown>[] }
    expect(body.itemContributions).toEqual([
      {
        id: CONTRIBUTION_ROW.id,
        itemId: ITEM_ID,
        action: 'fill',
        changes: CONTRIBUTION_ROW.changes,
        createdAt: CONTRIBUTION_ROW.createdAt.toISOString(),
      },
    ])
  })

  it('scopes the item contributions export to the caller and selects only the allow-listed columns', async () => {
    const token = await generateTestToken(SAFE_USER.id)
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(SAFE_USER)
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(SAFE_USER)

    await apiRequest('/v1/users/me/export?format=json', { token })

    const exportQuery = vi.mocked(db.query.itemContributions.findMany).mock.calls[0]?.[0]
    const whereClause = new PgDialect().sqlToQuery(exportQuery?.where as SQL)
    expect(whereClause.sql).toBe('"item_contributions"."user_id" = $1')
    expect(whereClause.params).toEqual([SAFE_USER.id])
    expect(Object.keys(exportQuery?.columns ?? {}).sort()).toEqual([...EXPECTED_EXPORT_KEYS].sort())
    const orderBy = (exportQuery?.orderBy as SQL[]).map(
      (clause) => new PgDialect().sqlToQuery(clause).sql,
    )
    expect(orderBy).toEqual([
      '"item_contributions"."created_at" desc',
      '"item_contributions"."id" desc',
    ])
  })

  it('registers item-contributions.csv with the exact allow-list required by RGPD', () => {
    const descriptor = EXPORT_ENTITY_REGISTRY.find(
      (entry) => entry.filename === 'item-contributions.csv',
    )
    expect(descriptor?.columns).toEqual(EXPECTED_EXPORT_KEYS)
  })

  it('maps item-contributions.csv rows through the allow-list mapper', async () => {
    const descriptor = EXPORT_ENTITY_REGISTRY.find(
      (entry) => entry.filename === 'item-contributions.csv',
    )
    vi.mocked(db.query.itemContributions.findMany).mockResolvedValueOnce([
      { ...CONTRIBUTION_ROW, userId: SAFE_USER.id },
    ] as never)

    const rows = await (
      descriptor as { fetchRows: (userId: string) => Promise<object[]> }
    ).fetchRows(SAFE_USER.id)

    expect(rows).toEqual([CONTRIBUTION_ROW])
  })
})

describe('item_contributions table lifecycle guarantees', () => {
  const { foreignKeys } = getTableConfig(itemContributions)
  const foreignKeyByColumn = new Map(
    foreignKeys.map((foreignKey) => [foreignKey.reference().columns[0]?.name, foreignKey.onDelete]),
  )

  it('keeps the contributions with user_id null when the contributor is hard-deleted', () => {
    expect(foreignKeyByColumn.get('user_id')).toBe('set null')
  })

  it('deletes the contributions with their item', () => {
    expect(foreignKeyByColumn.get('item_id')).toBe('cascade')
  })
})

describe('users table integrity guarantees', () => {
  const { indexes } = getTableConfig(users)

  it('enforces email uniqueness ignoring case', () => {
    const emailIndex = indexes.find((index) => index.config.name === 'users_email_lower_unique')
    const [expression] = emailIndex?.config.columns ?? []

    expect(emailIndex?.config.unique).toBe(true)
    expect(new PgDialect().sqlToQuery(expression as SQL).sql).toBe('lower("users"."email")')
  })
})

describe('user_deletion_audit table integrity guarantees', () => {
  const { columns, indexes } = getTableConfig(userDeletionAudit)

  it('keeps one audit row per deleted account', () => {
    const userIdIndex = indexes.find(
      (index) => index.config.name === 'user_deletion_audit_user_id_unique',
    )

    expect(userIdIndex?.config.unique).toBe(true)
    expect(userIdIndex?.config.columns.map((column) => 'name' in column && column.name)).toEqual([
      'user_id',
    ])
  })

  it('leaves hard_deleted_at empty until the account is hard-deleted', () => {
    const hardDeletedAt = columns.find((column) => column.name === 'hard_deleted_at')

    expect(hardDeletedAt?.notNull).toBe(false)
    expect(hardDeletedAt?.hasDefault).toBe(false)
  })
})

describe('email preferences and account locale (KEI-200)', () => {
  const DIGEST_ROW = {
    id: '00000000-0000-0000-0000-00000000d001',
    listId: '00000000-0000-0000-0000-00000000d101',
    userId: SAFE_USER.id,
    lastSentAt: new Date('2024-08-02T08:00:00.000Z'),
    createdAt: new Date('2024-08-01T08:00:00.000Z'),
    updatedAt: new Date('2024-08-02T08:00:00.000Z'),
  }
  const DIGEST_EXPORT_KEYS = ['listId', 'lastSentAt', 'createdAt']

  interface ProfileBody {
    user: {
      isMarketingOptedIn: boolean
      emailPreferences: { news: boolean; giftReserved: boolean }
      locale: string
    }
  }

  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(db.query.accessTokens.findFirst).mockResolvedValue(ACCESS_TOKEN_ENTRY)
  })

  function mockProfileUpdate(updatedUser: object): ReturnType<typeof vi.fn> {
    const setMock = vi.fn().mockReturnValueOnce({
      where: vi.fn().mockReturnValueOnce({
        returning: vi.fn().mockResolvedValueOnce([updatedUser]),
      }),
    })
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(SAFE_USER)
    vi.mocked(db.update).mockReturnValueOnce({ set: setMock } as never)
    return setMock
  }

  async function patchProfile(body: Record<string, unknown>): Promise<Response> {
    const token = await generateTestToken(SAFE_USER.id)
    return apiRequest('/v1/users/me', { method: 'PATCH', token, body })
  }

  it('GET /v1/users/me returns both email preferences off by default and the account locale', async () => {
    const token = await generateTestToken(SAFE_USER.id)
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(SAFE_USER)
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(SAFE_USER)

    const response = await apiRequest('/v1/users/me', { token })

    const body = usersGetProfileResponseSchema.parse(await response.json())
    expect(response.status).toBe(200)
    expect(body.user.emailPreferences).toEqual({ news: false, giftReserved: false })
    expect(body.user.locale).toBe('fr')
  })

  it('PATCH persists the gift-reserved preference alone and returns it', async () => {
    const setMock = mockProfileUpdate({ ...SAFE_USER, isGiftReservedEmailOptedIn: true })

    const response = await patchProfile({ emailPreferences: { giftReserved: true } })

    const body = usersUpdateProfileResponseSchema.parse(await response.json())
    expect(response.status).toBe(200)
    expect(setMock).toHaveBeenCalledExactlyOnceWith({ isGiftReservedEmailOptedIn: true })
    expect(body.user.emailPreferences).toEqual({ news: false, giftReserved: true })
  })

  it('PATCH resets the digest history when the gift-reserved preference is turned back on', async () => {
    mockProfileUpdate({ ...SAFE_USER, isGiftReservedEmailOptedIn: true })
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(SAFE_USER)

    const response = await patchProfile({ emailPreferences: { giftReserved: true } })

    expect(response.status).toBe(200)
    expect(vi.mocked(db.delete)).toHaveBeenCalledExactlyOnceWith(reservationDigests)
  })

  it('PATCH keeps the digest history when the gift-reserved preference was already on', async () => {
    const optedInUser = { ...SAFE_USER, isGiftReservedEmailOptedIn: true }
    mockProfileUpdate(optedInUser)
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(optedInUser)

    const response = await patchProfile({ emailPreferences: { giftReserved: true } })

    expect(response.status).toBe(200)
    expect(vi.mocked(db.delete)).not.toHaveBeenCalled()
  })

  it('PATCH multipart accepts emailPreferences as a JSON-encoded field', async () => {
    const setMock = mockProfileUpdate({ ...SAFE_USER, isGiftReservedEmailOptedIn: true })
    const token = await generateTestToken(SAFE_USER.id)

    const response = await apiMultipartRequest('/v1/users/me', {
      method: 'PATCH',
      token,
      fields: { emailPreferences: JSON.stringify({ giftReserved: true }) },
    })

    const body = usersUpdateProfileResponseSchema.parse(await response.json())
    expect(response.status).toBe(200)
    expect(setMock).toHaveBeenCalledExactlyOnceWith({ isGiftReservedEmailOptedIn: true })
    expect(body.user.emailPreferences).toEqual({ news: false, giftReserved: true })
  })

  it('PATCH writes emailPreferences.news to the marketing consent, winning over isMarketingOptedIn', async () => {
    const setMock = mockProfileUpdate({ ...SAFE_USER, isMarketingOptedIn: true })

    const response = await patchProfile({
      isMarketingOptedIn: false,
      emailPreferences: { news: true },
    })

    const body = (await response.json()) as ProfileBody
    expect(response.status).toBe(200)
    expect(setMock).toHaveBeenCalledExactlyOnceWith({ isMarketingOptedIn: true })
    expect(body.user.isMarketingOptedIn).toBe(true)
    expect(body.user.emailPreferences.news).toBe(true)
  })

  it('PATCH keeps accepting the legacy isMarketingOptedIn field', async () => {
    const setMock = mockProfileUpdate({ ...SAFE_USER, isMarketingOptedIn: true })

    const response = await patchProfile({ isMarketingOptedIn: true })

    expect(response.status).toBe(200)
    expect(setMock).toHaveBeenCalledExactlyOnceWith({ isMarketingOptedIn: true })
  })

  it('PATCH persists the account locale', async () => {
    const setMock = mockProfileUpdate({ ...SAFE_USER, locale: 'en' })

    const response = await patchProfile({ locale: 'en' })

    const body = (await response.json()) as ProfileBody
    expect(response.status).toBe(200)
    expect(setMock).toHaveBeenCalledExactlyOnceWith({ locale: 'en' })
    expect(body.user.locale).toBe('en')
  })

  it('PATCH of the account locale writes the user row only, never the language of their lists', async () => {
    mockProfileUpdate({ ...SAFE_USER, locale: 'en' })

    const response = await patchProfile({ locale: 'en' })

    expect(response.status).toBe(200)
    expect(vi.mocked(db.update)).toHaveBeenCalledExactlyOnceWith(users)
  })

  it('PATCH returns 422 when an email preference is not a boolean', async () => {
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(SAFE_USER)

    const response = await patchProfile({ emailPreferences: { giftReserved: 'yes' } })

    const body = (await response.json()) as { metadata: { issues: { path: string }[] } }
    expect(response.status).toBe(422)
    expect(body.metadata.issues[0]?.path).toBe('emailPreferences.giftReserved')
    expect(vi.mocked(db.update)).not.toHaveBeenCalled()
  })

  it('PATCH returns 422 when the locale is not supported', async () => {
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(SAFE_USER)

    const response = await patchProfile({ locale: 'de' })

    expect(response.status).toBe(422)
    expect(vi.mocked(db.update)).not.toHaveBeenCalled()
  })

  it('PATCH answers NO_FIELDS_TO_UPDATE for an empty emailPreferences object', async () => {
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(SAFE_USER)

    const response = await patchProfile({ emailPreferences: {} })

    const body = (await response.json()) as { code: string }
    expect(body.code).toBe('NO_FIELDS_TO_UPDATE')
    expect(vi.mocked(db.update)).not.toHaveBeenCalled()
  })

  it('exports the email preferences and the locale in the JSON profile', async () => {
    const token = await generateTestToken(SAFE_USER.id)
    const optedInUser = { ...SAFE_USER, isGiftReservedEmailOptedIn: true }
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(optedInUser)
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(optedInUser)

    const response = await apiRequest('/v1/users/me/export?format=json', { token })

    const body = (await response.json()) as { profile: ProfileBody['user'] }
    expect(body.profile.emailPreferences).toEqual({ news: false, giftReserved: true })
    expect(body.profile.locale).toBe('fr')
  })

  it('writes the email preferences and the locale into flattened profile.csv columns', async () => {
    const { Stringifier } = await import('csv-stringify')
    const descriptor = EXPORT_ENTITY_REGISTRY.find((entry) => entry.filename === 'profile.csv')
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce({
      ...SAFE_USER,
      isGiftReservedEmailOptedIn: true,
    })

    const rows = await (
      descriptor as { fetchRows: (userId: string) => Promise<object[]> }
    ).fetchRows(SAFE_USER.id)
    const columns = ['emailPreferences.news', 'emailPreferences.giftReserved', 'locale']
    const stringifier = new Stringifier({ header: true, columns, cast: { boolean: String } })
    const chunks: string[] = []
    stringifier.on('data', (chunk: Buffer | string) => chunks.push(chunk.toString()))
    rows.forEach((row) => stringifier.write(row))
    stringifier.end()
    await new Promise<void>((resolve) => stringifier.on('end', resolve))

    expect(descriptor?.columns).toEqual(expect.arrayContaining(columns))
    expect(chunks.join('')).toBe(
      'emailPreferences.news,emailPreferences.giftReserved,locale\nfalse,true,fr\n',
    )
  })

  it('exports the reservation digests of the caller with listId and dates only', async () => {
    const token = await generateTestToken(SAFE_USER.id)
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(SAFE_USER)
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(SAFE_USER)
    vi.mocked(db.query.reservationDigests.findMany).mockResolvedValueOnce([DIGEST_ROW])

    const response = await apiRequest('/v1/users/me/export?format=json', { token })

    const body = (await response.json()) as { reservationDigests: Record<string, unknown>[] }
    const exportQuery = vi.mocked(db.query.reservationDigests.findMany).mock.calls[0]?.[0]
    const whereClause = new PgDialect().sqlToQuery(exportQuery?.where as SQL)
    expect(whereClause.sql).toBe('"reservation_digests"."user_id" = $1')
    expect(whereClause.params).toEqual([SAFE_USER.id])
    expect(body.reservationDigests).toEqual([
      {
        listId: DIGEST_ROW.listId,
        lastSentAt: DIGEST_ROW.lastSentAt.toISOString(),
        createdAt: DIGEST_ROW.createdAt.toISOString(),
      },
    ])
  })

  it('registers reservation-digests.csv with the exact allow-list required by RGPD', async () => {
    const descriptor = EXPORT_ENTITY_REGISTRY.find(
      (entry) => entry.filename === 'reservation-digests.csv',
    )
    vi.mocked(db.query.reservationDigests.findMany).mockResolvedValueOnce([DIGEST_ROW])

    const rows = await (
      descriptor as { fetchRows: (userId: string) => Promise<object[]> }
    ).fetchRows(SAFE_USER.id)

    expect(descriptor?.columns).toEqual(DIGEST_EXPORT_KEYS)
    expect(rows).toEqual([
      {
        listId: DIGEST_ROW.listId,
        lastSentAt: DIGEST_ROW.lastSentAt,
        createdAt: DIGEST_ROW.createdAt,
      },
    ])
  })
})

describe('first name and last name (KEI-232)', () => {
  const NAMED_USER = { ...SAFE_USER, firstName: 'Jane', lastName: 'Doe' }

  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(db.query.accessTokens.findFirst).mockResolvedValue(ACCESS_TOKEN_ENTRY)
  })

  function mockProfileUpdate(updatedUser: object): ReturnType<typeof vi.fn> {
    const setMock = vi.fn().mockReturnValueOnce({
      where: vi.fn().mockReturnValueOnce({
        returning: vi.fn().mockResolvedValueOnce([updatedUser]),
      }),
    })
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(SAFE_USER)
    vi.mocked(db.update).mockReturnValueOnce({ set: setMock } as never)
    return setMock
  }

  async function patchProfile(body: Record<string, unknown>): Promise<Response> {
    const token = await generateTestToken(SAFE_USER.id)
    return apiRequest('/v1/users/me', { method: 'PATCH', token, body })
  }

  it('GET /v1/users/me returns null names by default', async () => {
    const token = await generateTestToken(SAFE_USER.id)
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(SAFE_USER)
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(SAFE_USER)

    const response = await apiRequest('/v1/users/me', { token })

    const body = usersGetProfileResponseSchema.parse(await response.json())
    expect(response.status).toBe(200)
    expect(body.user).toMatchObject({ firstName: null, lastName: null })
  })

  it('GET /v1/users/me returns the stored names', async () => {
    const token = await generateTestToken(SAFE_USER.id)
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(NAMED_USER)
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(NAMED_USER)

    const response = await apiRequest('/v1/users/me', { token })

    const body = usersGetProfileResponseSchema.parse(await response.json())
    expect(body.user).toMatchObject({ firstName: 'Jane', lastName: 'Doe' })
  })

  it('PATCH trims and saves the names on their own, without NO_FIELDS_TO_UPDATE', async () => {
    const setMock = mockProfileUpdate(NAMED_USER)

    const response = await patchProfile({ firstName: '  Jane ', lastName: ' Doe  ' })

    const body = usersUpdateProfileResponseSchema.parse(await response.json())
    expect(response.status).toBe(200)
    expect(setMock).toHaveBeenCalledExactlyOnceWith({ firstName: 'Jane', lastName: 'Doe' })
    expect(body.user).toMatchObject({ firstName: 'Jane', lastName: 'Doe' })
  })

  it('PATCH saves only the first name when the last name is omitted', async () => {
    const setMock = mockProfileUpdate({ ...SAFE_USER, firstName: 'Jane' })

    const response = await patchProfile({ firstName: 'Jane' })

    expect(response.status).toBe(200)
    expect(setMock).toHaveBeenCalledExactlyOnceWith({ firstName: 'Jane' })
  })

  it('PATCH clears a name sent as null or as a blank string', async () => {
    const setMock = mockProfileUpdate(SAFE_USER)

    const response = await patchProfile({ firstName: null, lastName: '   ' })

    const body = usersUpdateProfileResponseSchema.parse(await response.json())
    expect(response.status).toBe(200)
    expect(setMock).toHaveBeenCalledExactlyOnceWith({ firstName: null, lastName: null })
    expect(body.user).toMatchObject({ firstName: null, lastName: null })
  })

  it('PATCH multipart clears a name sent as an empty field', async () => {
    const setMock = mockProfileUpdate(SAFE_USER)
    const token = await generateTestToken(SAFE_USER.id)

    const response = await apiMultipartRequest('/v1/users/me', {
      method: 'PATCH',
      token,
      fields: { firstName: '', lastName: 'Doe' },
    })

    expect(response.status).toBe(200)
    expect(setMock).toHaveBeenCalledExactlyOnceWith({ firstName: null, lastName: 'Doe' })
  })

  it.each([
    ['firstName', MAX_FIRST_NAME_LENGTH],
    ['lastName', MAX_LAST_NAME_LENGTH],
  ])('PATCH returns 422 on %s over its max length', async (field, maxLength) => {
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(SAFE_USER)

    const response = await patchProfile({ [field]: 'a'.repeat(maxLength + 1) })

    const body = (await response.json()) as { metadata: { issues: { path: string }[] } }
    expect(response.status).toBe(422)
    expect(body.metadata.issues[0]?.path).toBe(field)
    expect(vi.mocked(db.update)).not.toHaveBeenCalled()
  })

  it('exports the names in the JSON profile', async () => {
    const token = await generateTestToken(SAFE_USER.id)
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(NAMED_USER)
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(NAMED_USER)

    const response = await apiRequest('/v1/users/me/export?format=json', { token })

    const body = (await response.json()) as {
      profile: { firstName: string | null; lastName: string | null }
    }
    expect(body.profile).toMatchObject({ firstName: 'Jane', lastName: 'Doe' })
  })

  it('writes the names into profile.csv columns', async () => {
    const { Stringifier } = await import('csv-stringify')
    const descriptor = EXPORT_ENTITY_REGISTRY.find((entry) => entry.filename === 'profile.csv')
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(NAMED_USER)

    const rows = await (
      descriptor as { fetchRows: (userId: string) => Promise<object[]> }
    ).fetchRows(SAFE_USER.id)
    const columns = ['firstName', 'lastName']
    const stringifier = new Stringifier({ header: true, columns })
    const chunks: string[] = []
    stringifier.on('data', (chunk: Buffer | string) => chunks.push(chunk.toString()))
    rows.forEach((row) => stringifier.write(row))
    stringifier.end()
    await new Promise<void>((resolve) => stringifier.on('end', resolve))

    expect(descriptor?.columns).toEqual(expect.arrayContaining(columns))
    expect(chunks.join('')).toBe('firstName,lastName\nJane,Doe\n')
  })
})

describe('RGPD export — CSV value formatting', () => {
  async function renderCsv(columns: string[], row: Record<string, unknown>): Promise<string> {
    const stringifier = createEntityStringifier(columns)
    stringifier.write(row)
    stringifier.end()
    const chunks: string[] = []
    for await (const chunk of stringifier) chunks.push(String(chunk))
    return chunks.join('')
  }

  it('writes dates as ISO 8601, like the JSON export', async () => {
    const createdAt = new Date('2026-03-04T05:06:07.000Z')

    const csv = await renderCsv(['createdAt'], { createdAt })

    expect(csv).toBe('createdAt\n2026-03-04T05:06:07.000Z\n')
  })

  it('writes booleans as true / false, never as 1 or an empty cell', async () => {
    const csv = await renderCsv(['isAddedByMe', 'isMarketingOptedIn'], {
      isAddedByMe: true,
      isMarketingOptedIn: false,
    })

    expect(csv).toBe('isAddedByMe,isMarketingOptedIn\ntrue,false\n')
  })

  it('keeps null as an empty cell', async () => {
    const csv = await renderCsv(['deletedAt'], { deletedAt: null })

    expect(csv).toBe('deletedAt\n\n')
  })
})
