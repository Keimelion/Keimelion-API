import type { User } from './users.schema.js'

// Ends a pending email change: spread it into every write that applies it or makes it obsolete
// (confirmation, expiry cleanup, new password, account deletion), otherwise the link sent to the new
// address keeps working.
export const CLEARED_EMAIL_CHANGE = {
  pendingEmail: null,
  emailChangeTokenHash: null,
  emailChangeTokenExpiresAt: null,
} as const satisfies Pick<
  User,
  'pendingEmail' | 'emailChangeTokenHash' | 'emailChangeTokenExpiresAt'
>
