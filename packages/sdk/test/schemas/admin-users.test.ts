import { describe, expect, expectTypeOf, it } from 'vitest'
import {
  ADMIN_USERS_FILTERS,
  adminUserDetailSchema,
} from '../../src/schemas/admin/users/admin-user-detail.js'
import {
  BAN_REASON_MAX_LENGTH,
  adminUsersBanRequestSchema,
} from '../../src/schemas/admin/users/ban-user.js'
import {
  adminUsersCreateRequestSchema,
  type AdminUsersCreateRequestParsed,
} from '../../src/schemas/admin/users/create-user.js'
import { adminUsersUpdateRequestSchema } from '../../src/schemas/admin/users/update-user.js'
import { STAFF_ROLE_VALUES, type UserRole } from '../../src/enums/user-role.js'
import { USER_STATUS_VALUES, type UserStatus } from '../../src/enums/user-status.js'
import { buildUserDetailWire } from '../fixtures.js'

describe('adminUsersCreateRequestSchema', () => {
  it.each(['user', 'creator', 'moderator', 'admin'] as const)('accepts the %s role', (role) => {
    const parsed = adminUsersCreateRequestSchema.parse({ email: 'Someone@Example.com', role })

    expect(parsed).toEqual({ email: 'someone@example.com', username: null, role })
  })

  it('rejects an unknown role', () => {
    const result = adminUsersCreateRequestSchema.safeParse({
      email: 'a@example.com',
      role: 'owner',
    })

    expect(result.success).toBe(false)
    expect(result.error?.issues.map((issue) => issue.path.join('.'))).toEqual(['role'])
  })

  it('types the parsed role as any user role', () => {
    expectTypeOf<AdminUsersCreateRequestParsed['role']>().toEqualTypeOf<UserRole>()
  })
})

describe('adminUsersUpdateRequestSchema', () => {
  it('still accepts the user role when changing an existing account', () => {
    const parsed = adminUsersUpdateRequestSchema.parse({ role: 'user' })

    expect(parsed.role).toBe('user')
  })

  it('accepts the creator role, which is not a staff role', () => {
    expect(adminUsersUpdateRequestSchema.parse({ role: 'creator' }).role).toBe('creator')
    expect(STAFF_ROLE_VALUES).not.toContain('creator')
  })
})

describe('admin user status', () => {
  it('declares the statuses in precedence order', () => {
    expect(USER_STATUS_VALUES).toEqual([
      'pending_deletion',
      'banned',
      'invited',
      'unverified',
      'inactive',
      'active',
    ])
  })

  it('filters the list by status with eq and in', () => {
    expect(ADMIN_USERS_FILTERS.status).toEqual(['eq', 'in'])
  })

  it('requires the stored status and a nullable activatedAt on the admin user detail', () => {
    const wire = {
      ...buildUserDetailWire(),
      bannedAt: null,
      banReason: null,
      deletedAt: null,
      activatedAt: null,
      reservationsCount: 0,
    }

    expect(adminUserDetailSchema.safeParse(wire).success).toBe(false)
    expect(adminUserDetailSchema.parse({ ...wire, status: 'invited' }).activatedAt).toBeNull()
    expectTypeOf<
      ReturnType<typeof adminUserDetailSchema.parse>['status']
    >().toEqualTypeOf<UserStatus>()
  })
})

describe('adminUsersBanRequestSchema', () => {
  it('trims the reason and accepts it up to the maximum length', () => {
    const longest = 'a'.repeat(BAN_REASON_MAX_LENGTH)

    expect(adminUsersBanRequestSchema.parse({ reason: '  Spam  ' })).toEqual({ reason: 'Spam' })
    expect(adminUsersBanRequestSchema.parse({ reason: longest }).reason).toBe(longest)
  })

  it.each([
    ['missing', {}],
    ['empty', { reason: '' }],
    ['blank', { reason: '   ' }],
    ['too long', { reason: 'a'.repeat(BAN_REASON_MAX_LENGTH + 1) }],
  ])('rejects a %s reason', (_case, body) => {
    expect(adminUsersBanRequestSchema.safeParse(body).success).toBe(false)
  })
})
