import { describe, it, expect, vi, beforeEach } from 'vitest'
import { eq } from 'drizzle-orm'
import type { DbTransaction } from '../../client.js'
import { users } from './users.schema.js'
import { userDeletionAudit } from '../user-deletion-audit/user-deletion-audit.schema.js'
import { insertDeletionAudit, lockUser, recordHardDeletionAudit } from './users.repository.js'

describe('lockUser', () => {
  function buildLockTx(rows: { id: string }[]) {
    const forSpy = vi.fn((_strength: string) => Promise.resolve(rows))
    const tx = { select: () => ({ from: () => ({ where: () => ({ for: forSpy }) }) }) }
    return { tx: tx as unknown as DbTransaction, forSpy }
  }

  it('resolves the id of the locked account, without blocking the foreign key checks', async () => {
    const { tx, forSpy } = buildLockTx([{ id: 'user-1' }])

    await expect(lockUser(eq(users.id, 'user-1'), tx)).resolves.toBe('user-1')

    expect(forSpy).toHaveBeenCalledExactlyOnceWith('no key update')
  })

  it('resolves null when no account matches the condition', async () => {
    const { tx } = buildLockTx([])

    await expect(lockUser(eq(users.id, 'user-1'), tx)).resolves.toBeNull()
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
