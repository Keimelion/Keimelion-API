import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

vi.mock('../../db/entities/users/users.repository.js', () => ({
  findUsersEligibleForHardDelete: vi.fn(),
  hardDeleteUser: vi.fn(),
  insertDeletionAudit: vi.fn(),
}))

vi.mock('../../features/reservations/reservations.service.js', () => ({
  reconcileListItemsForUserHardDelete: vi.fn(),
}))

vi.mock('../../shared/utils/logger.js', () => ({
  logger: {
    info: vi.fn(),
    error: vi.fn(),
    warn: vi.fn(),
  },
}))

import { findUsersEligibleForHardDelete, hardDeleteUser, insertDeletionAudit } from '../../db/entities/users/users.repository.js'
import { reconcileListItemsForUserHardDelete } from '../../features/reservations/reservations.service.js'
import { db } from '../../db/client.js'
import { logger } from '../../shared/utils/logger.js'
import { ONE_HOUR_MS, ONE_SECOND_MS } from '../../shared/utils/time.js'
import { hardDeleteInactiveUsers } from './hard-delete-inactive-users.js'
import type { User } from '../../db/entities/users/users.schema.js'

const START = new Date('2026-12-09T00:00:00.000Z')
const FIRST_RUN_AT = new Date('2026-12-09T00:40:00.000Z')

function makeUser(overrides: Partial<User> = {}): User {
  return {
    id: 'user-uuid-1',
    email: 'user@example.com',
    username: null,
    firstName: null,
    lastName: null,
    passwordHash: null,
    authProvider: 'email',
    role: 'user',
    avatarImageId: null,
    isCgvAccepted: false,
    cgvAcceptedAt: null,
    isMarketingOptedIn: false,
    isGiftReservedEmailOptedIn: false,
    locale: 'fr' as const,
    defaultCurrencyCode: 'USD',
    emailVerifyToken: null,
    emailVerifyTokenExpiresAt: null,
    emailVerifiedAt: null,
    passwordResetToken: null,
    passwordResetTokenExpiresAt: null,
    lastActiveAt: null,
    activatedAt: new Date('2024-01-01'),
    userStatus: 'active',
    deletedAt: null,
    bannedAt: null,
    banReason: null,
    createdAt: new Date('2020-01-01'),
    updatedAt: new Date('2020-01-01'),
    ...overrides,
  }
}

describe('hard-delete-inactive-users cron job', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(START)
    vi.clearAllMocks()
    vi.mocked(db.transaction).mockImplementation(async (callback) => {
      return (callback as (tx: unknown) => Promise<unknown>)({})
    })
  })

  afterEach(() => {
    hardDeleteInactiveUsers.stop()
    vi.useRealTimers()
  })

  it('runs hourly at :40 UTC, not at startup', async () => {
    vi.mocked(findUsersEligibleForHardDelete).mockResolvedValueOnce([])
    hardDeleteInactiveUsers.start()
    await vi.advanceTimersByTimeAsync(FIRST_RUN_AT.getTime() - START.getTime() - ONE_SECOND_MS)
    expect(vi.mocked(findUsersEligibleForHardDelete)).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(ONE_SECOND_MS)
    expect(vi.mocked(findUsersEligibleForHardDelete)).toHaveBeenCalledOnce()
  })

  it('hard-deletes soft-deleted grace users and logs count', async () => {
    const user = makeUser({ deletedAt: new Date('2020-01-01') })
    vi.mocked(findUsersEligibleForHardDelete).mockResolvedValueOnce([
      { user, reason: 'soft_delete_grace' },
    ])
    hardDeleteInactiveUsers.start()
    await vi.advanceTimersByTimeAsync(ONE_HOUR_MS)
    expect(vi.mocked(db.transaction)).toHaveBeenCalledOnce()
    expect(vi.mocked(logger.info)).toHaveBeenCalledWith(
      { processedCount: 1 },
      'Hard-delete inactive users completed',
    )
  })

  it('hard-deletes inactive users and logs count', async () => {
    const user = makeUser()
    vi.mocked(findUsersEligibleForHardDelete).mockResolvedValueOnce([
      { user, reason: 'inactive_24mo' },
    ])
    hardDeleteInactiveUsers.start()
    await vi.advanceTimersByTimeAsync(ONE_HOUR_MS)
    expect(vi.mocked(db.transaction)).toHaveBeenCalledOnce()
    expect(vi.mocked(logger.info)).toHaveBeenCalledWith(
      { processedCount: 1 },
      'Hard-delete inactive users completed',
    )
  })

  it('does not touch ineligible users', async () => {
    vi.mocked(findUsersEligibleForHardDelete).mockResolvedValueOnce([])
    hardDeleteInactiveUsers.start()
    await vi.advanceTimersByTimeAsync(ONE_HOUR_MS)
    expect(vi.mocked(db.transaction)).not.toHaveBeenCalled()
    expect(vi.mocked(logger.info)).toHaveBeenCalledWith(
      { processedCount: 0 },
      'Hard-delete inactive users completed',
    )
  })

  it('inserts audit row in same transaction as delete', async () => {
    const user = makeUser({ deletedAt: new Date('2020-01-01') })
    vi.mocked(findUsersEligibleForHardDelete).mockResolvedValueOnce([
      { user, reason: 'soft_delete_grace' },
    ])
    hardDeleteInactiveUsers.start()
    await vi.advanceTimersByTimeAsync(ONE_HOUR_MS)
    expect(vi.mocked(insertDeletionAudit)).toHaveBeenCalledOnce()
    expect(vi.mocked(hardDeleteUser)).toHaveBeenCalledOnce()
    const insertCall = vi.mocked(insertDeletionAudit).mock.calls[0]
    const deleteCall = vi.mocked(hardDeleteUser).mock.calls[0]
    expect(insertCall).toBeDefined()
    expect(deleteCall).toBeDefined()
    expect(insertCall?.[1]).toMatchObject({
      userId: user.id,
      email: user.email,
      deletedAt: user.deletedAt,
      reason: 'soft_delete_grace',
    })
    expect(deleteCall?.[0]).toBe(user.id)
  })

  it('reconciles list-item reservation counters BEFORE deleting the user', async () => {
    const user = makeUser({ deletedAt: new Date('2020-01-01') })
    vi.mocked(findUsersEligibleForHardDelete).mockResolvedValueOnce([
      { user, reason: 'soft_delete_grace' },
    ])

    const callOrder: string[] = []
    vi.mocked(reconcileListItemsForUserHardDelete).mockImplementationOnce(() => {
      callOrder.push('reconcile')
      return Promise.resolve()
    })
    vi.mocked(hardDeleteUser).mockImplementationOnce(() => {
      callOrder.push('delete')
      return Promise.resolve()
    })

    hardDeleteInactiveUsers.start()
    await vi.advanceTimersByTimeAsync(ONE_HOUR_MS)

    expect(vi.mocked(reconcileListItemsForUserHardDelete)).toHaveBeenCalledOnce()
    const reconcileCall = vi.mocked(reconcileListItemsForUserHardDelete).mock.calls[0]
    expect(reconcileCall?.[0]).toBe(user.id)
    expect(callOrder).toEqual(['reconcile', 'delete'])
  })

  it('logs error and continues when a per-user transaction fails', async () => {
    const failingUser = makeUser({ id: 'user-1', email: 'fail@example.com' })
    const successUser = makeUser({ id: 'user-2', email: 'success@example.com' })
    vi.mocked(findUsersEligibleForHardDelete).mockResolvedValueOnce([
      { user: failingUser, reason: 'inactive_24mo' },
      { user: successUser, reason: 'inactive_24mo' },
    ])
    const transactionError = new Error('DB transaction failure')
    vi.mocked(db.transaction)
      .mockRejectedValueOnce(transactionError)
      .mockImplementationOnce(async (callback) => {
        return (callback as (tx: unknown) => Promise<unknown>)({})
      })
    hardDeleteInactiveUsers.start()
    await vi.advanceTimersByTimeAsync(ONE_HOUR_MS)
    expect(vi.mocked(logger.error)).toHaveBeenCalledWith(
      { error: transactionError },
      'Failed to hard-delete user',
    )
    expect(vi.mocked(logger.info)).toHaveBeenCalledWith(
      { processedCount: 1 },
      'Hard-delete inactive users completed',
    )
  })

  it('overlap guard prevents concurrent runs', async () => {
    let resolveFirst!: (value: unknown) => void
    const firstRunPromise = new Promise((resolve) => {
      resolveFirst = resolve
    })
    vi.mocked(findUsersEligibleForHardDelete).mockReturnValueOnce(
      firstRunPromise as Promise<never>,
    )
    vi.mocked(findUsersEligibleForHardDelete).mockResolvedValue([])
    hardDeleteInactiveUsers.start()
    await vi.advanceTimersByTimeAsync(ONE_HOUR_MS)
    await vi.advanceTimersByTimeAsync(ONE_HOUR_MS)
    expect(vi.mocked(findUsersEligibleForHardDelete)).toHaveBeenCalledOnce()
    resolveFirst([])
    await vi.advanceTimersByTimeAsync(0)
    await vi.advanceTimersByTimeAsync(ONE_HOUR_MS)
    expect(vi.mocked(findUsersEligibleForHardDelete)).toHaveBeenCalledTimes(2)
  })

  it('stop cancels scheduled runs', async () => {
    vi.mocked(findUsersEligibleForHardDelete).mockResolvedValue([])
    hardDeleteInactiveUsers.start()
    hardDeleteInactiveUsers.stop()
    await vi.advanceTimersByTimeAsync(ONE_HOUR_MS * 3)
    expect(vi.mocked(findUsersEligibleForHardDelete)).not.toHaveBeenCalled()
  })

  it('logs error when findUsersEligibleForHardDelete throws', async () => {
    const error = new Error('DB failure')
    vi.mocked(findUsersEligibleForHardDelete).mockRejectedValueOnce(error)
    hardDeleteInactiveUsers.start()
    await vi.advanceTimersByTimeAsync(ONE_HOUR_MS)
    expect(vi.mocked(logger.error)).toHaveBeenCalledWith(
      { error },
      'Hard-delete inactive users failed',
    )
  })
})
