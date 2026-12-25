import type { User } from '../../../db/entities/users/users.schema.js'
import { SupportedCurrencies } from '@keimelion/sdk/enums'

/**
 * Canonical admin user row used across admin feature tests.
 *
 * Typed as `User` so TypeScript surfaces any new `users` column at compile
 * time, forcing a single update point when the schema evolves.
 *
 * Per-test variants (NON_ADMIN_USER, TARGET_USER, …) should be built via
 * `makeAdminUser({ id: ..., role: 'user' })` to inherit every field.
 */
export const ADMIN_USER_FIXTURE: User = {
  id: '00000000-0000-0000-0000-000000000001',
  email: 'admin@example.com',
  username: 'adminuser',
  firstName: null,
  lastName: null,
  passwordHash: 'hashed',
  authProvider: 'email',
  role: 'admin',
  avatarImageId: null,
  cgvAcceptedAt: new Date('2024-01-01'),
  isMarketingOptedIn: false,
  isGiftReservedEmailOptedIn: false,
  locale: 'fr',
  defaultCurrencyCode: SupportedCurrencies.EUR,
  emailVerifyTokenHash: null,
  emailVerifyTokenExpiresAt: null,
  emailVerifiedAt: new Date('2024-01-02'),
  passwordResetTokenHash: null,
  passwordResetTokenExpiresAt: null,
  pendingEmail: null,
  emailChangeTokenHash: null,
  emailChangeTokenExpiresAt: null,
  lastActiveAt: null,
  activatedAt: new Date('2024-01-01'),
  userStatus: 'active',
  deletedAt: null,
  bannedAt: null,
  banReason: null,
  createdAt: new Date('2024-01-01'),
  updatedAt: new Date('2024-01-01'),
}

export function makeAdminUser(overrides: Partial<User> = {}): User {
  return { ...ADMIN_USER_FIXTURE, ...overrides }
}
