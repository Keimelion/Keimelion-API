import type { db as Db } from '../../client.js'
import { UserTokenTypes } from '../../../shared/enums/user-token-type.js'
import { hashSha256Hex } from '../../../shared/utils/hash.js'
import { userTokens } from './user-tokens.schema.js'

/**
 * Deterministic raw reset tokens for dev — hashed with SHA-256 before storage
 * (matches the hash scheme used by `requestPasswordReset` in `auth.service.ts`).
 * Expose the RAW tokens here so a dev can hit `POST /auth/reset-password` with
 * them during manual QA.
 */
export const DEV_RESET_TOKENS = {
  USER_VALID: 'dev-reset-token-user-valid-01',
  USER_EXPIRED: 'dev-reset-token-user-expired-01',
  STAFF_INVITATION: 'dev-reset-token-staff-invitation-01',
  STAFF_INVITATION_EXPIRED: 'dev-reset-token-staff-invitation-expired-01',
} as const

interface PasswordResetFixture {
  userEmail: string
  rawToken: string
  expiresAt: Date
}

const PASSWORD_RESET_FIXTURES: readonly PasswordResetFixture[] = [
  {
    userEmail: 'user@example.com',
    rawToken: DEV_RESET_TOKENS.USER_VALID,
    expiresAt: new Date('2099-12-31T23:59:59Z'),
  },
  {
    userEmail: 'unverified.user@example.com',
    rawToken: DEV_RESET_TOKENS.USER_EXPIRED,
    expiresAt: new Date('2024-01-01T00:00:00Z'),
  },
  {
    userEmail: 'invited.moderator@example.com',
    rawToken: DEV_RESET_TOKENS.STAFF_INVITATION,
    expiresAt: new Date('2099-12-31T23:59:59Z'),
  },
  {
    userEmail: 'expired.invitation.admin@example.com',
    rawToken: DEV_RESET_TOKENS.STAFF_INVITATION_EXPIRED,
    expiresAt: new Date('2026-10-02T09:00:00Z'),
  },
]

export async function seedUserTokens(db: typeof Db): Promise<void> {
  const userRows = await db.query.users.findMany({ columns: { id: true, email: true } })
  const userIdByEmail = new Map(userRows.map((row) => [row.email, row.id]))

  const values = PASSWORD_RESET_FIXTURES.flatMap(({ userEmail, rawToken, expiresAt }) => {
    const userId = userIdByEmail.get(userEmail)
    if (userId === undefined) return []
    const tokenHash = hashSha256Hex(rawToken)
    return [{ userId, type: UserTokenTypes.PASSWORD_RESET, tokenHash, expiresAt }]
  })

  const inserted = await db
    .insert(userTokens)
    .values(values)
    .onConflictDoNothing()
    .returning({ userId: userTokens.userId })
  console.log(`  user_tokens  ${String(inserted.length)} rows`)
}
