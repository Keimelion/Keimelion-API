import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { SQL } from 'drizzle-orm'
import { PgDialect } from 'drizzle-orm/pg-core'
import { db } from '../../client.js'
import type { DbTransaction } from '../../client.js'
import { userDeletionAudit } from '../user-deletion-audit/user-deletion-audit.schema.js'
import {
  clearExpiredEmailVerifyTokens,
  insertDeletionAudit,
  recordHardDeletionAudit,
} from './users.repository.js'

describe('clearExpiredEmailVerifyTokens', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('nulls the token and expiry of every row whose token expired before now and returns the count', async () => {
    const now = new Date('2026-06-01T00:00:00.000Z')
    const whereSpy = vi.fn().mockReturnValueOnce({
      returning: vi.fn().mockResolvedValueOnce([{ id: 'user-1' }, { id: 'user-2' }]),
    })
    const setSpy = vi.fn().mockReturnValueOnce({ where: whereSpy })
    vi.mocked(db.update).mockReturnValueOnce({ set: setSpy } as never)

    const clearedCount = await clearExpiredEmailVerifyTokens(now)

    const where = new PgDialect().sqlToQuery(whereSpy.mock.calls[0]?.[0] as SQL)
    expect(clearedCount).toBe(2)
    expect(setSpy).toHaveBeenCalledExactlyOnceWith({
      emailVerifyTokenHash: null,
      emailVerifyTokenExpiresAt: null,
    })
    expect(where.sql).toBe('"users"."email_verify_token_expires_at" < $1')
    expect(where.params).toEqual([now.toISOString()])
  })
})

describe('deletion audit', () => {
  const AUDIT_INPUT = {
    userId: '00000000-0000-0000-0000-000000000001',
    email: 'user@example.com',
    deletedAt: new Date('2026-12-01T10:00:00Z'),
    reason: 'user_request' as const,
  }

  function buildAuditTx(): {
    tx: DbTransaction
    valuesSpy: ReturnType<typeof vi.fn>
    conflictSpy: ReturnType<typeof vi.fn>
  } {
    const conflictSpy = vi.fn().mockResolvedValueOnce(undefined)
    const valuesSpy = vi.fn(() =>
      Object.assign(Promise.resolve(undefined), { onConflictDoUpdate: conflictSpy }),
    )
    const tx = { insert: vi.fn(() => ({ values: valuesSpy })) } as unknown as DbTransaction
    return { tx, valuesSpy, conflictSpy }
  }

  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('writes the deletion request row without a hard deletion date', async () => {
    const { tx, valuesSpy, conflictSpy } = buildAuditTx()

    await insertDeletionAudit(tx, AUDIT_INPUT)

    expect(valuesSpy).toHaveBeenCalledExactlyOnceWith(AUDIT_INPUT)
    expect(conflictSpy).not.toHaveBeenCalled()
  })

  it('completes the existing row of the account on hard delete instead of adding a second one', async () => {
    const { tx, valuesSpy, conflictSpy } = buildAuditTx()

    await recordHardDeletionAudit(tx, { ...AUDIT_INPUT, reason: 'soft_delete_grace' })

    const inserted = valuesSpy.mock.calls[0]?.[0] as { hardDeletedAt: Date }
    expect(inserted).toMatchObject({ ...AUDIT_INPUT, reason: 'soft_delete_grace' })
    expect(inserted.hardDeletedAt).toBeInstanceOf(Date)
    expect(conflictSpy).toHaveBeenCalledExactlyOnceWith({
      target: userDeletionAudit.userId,
      set: { hardDeletedAt: inserted.hardDeletedAt },
    })
  })
})
