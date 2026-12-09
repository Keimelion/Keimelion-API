import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { SQL } from 'drizzle-orm'
import { PgDialect } from 'drizzle-orm/pg-core'
import { db } from '../../client.js'
import { clearExpiredEmailVerifyTokens } from './users.repository.js'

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
      emailVerifyToken: null,
      emailVerifyTokenExpiresAt: null,
    })
    expect(where.sql).toBe('"users"."email_verify_token_expires_at" < $1')
    expect(where.params).toEqual([now.toISOString()])
  })
})
