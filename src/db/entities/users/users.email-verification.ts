import { env } from '../../../config/env.js'
import { ONE_DAY_MS } from '../../../shared/utils/time.js'
import type { User } from './users.schema.js'

export type EmailVerificationFields = Pick<User, 'emailVerifiedAt' | 'createdAt'>

// Never stored: derived from createdAt, so a new EMAIL_VERIFICATION_GRACE_DAYS applies to every
// unverified account, existing ones included.
export function computeEmailVerificationDeadline(user: EmailVerificationFields): Date | null {
  if (user.emailVerifiedAt) return null
  return new Date(user.createdAt.getTime() + env.EMAIL_VERIFICATION_GRACE_DAYS * ONE_DAY_MS)
}

export function isEmailVerificationOverdue(user: EmailVerificationFields, now: Date): boolean {
  const deadline = computeEmailVerificationDeadline(user)
  return deadline !== null && now >= deadline
}

// The verify-email token is kept after verification so a used link keeps answering until it
// expires (idempotent verify-email). Spread this into every write that ends the token's purpose:
// expiry cleanup, account deletion / anonymisation, and any future write clearing emailVerifiedAt,
// otherwise the kept link silently re-verifies the account.
export const CLEARED_EMAIL_VERIFY_TOKEN = {
  emailVerifyTokenHash: null,
  emailVerifyTokenExpiresAt: null,
} as const satisfies Pick<User, 'emailVerifyTokenHash' | 'emailVerifyTokenExpiresAt'>
