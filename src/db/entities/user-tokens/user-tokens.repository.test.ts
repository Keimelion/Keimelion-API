import type { SQL } from 'drizzle-orm'
import { describe, expect, it, vi } from 'vitest'
import { db } from '../../client.js'
import { renderSql } from '../../../shared/test/render-sql.js'
import { deleteExpiredUserTokens } from './user-tokens.repository.js'
import { userTokens } from './user-tokens.schema.js'

describe('deleteExpiredUserTokens', () => {
  it('deletes the tokens of every type expired before now and returns the count', async () => {
    const now = new Date('2026-06-01T00:00:00.000Z')
    const whereSpy = vi.fn((_condition: SQL) => ({
      returning: () => Promise.resolve([{ userId: 'user-1' }, { userId: 'user-2' }]),
    }))
    vi.mocked(db.delete).mockReturnValueOnce({ where: whereSpy } as never)

    const deletedCount = await deleteExpiredUserTokens(now)

    const where = renderSql(whereSpy.mock.calls[0]?.[0])
    expect(deletedCount).toBe(2)
    expect(db.delete).toHaveBeenCalledExactlyOnceWith(userTokens)
    expect(where.sql).toBe('"user_tokens"."expires_at" < $1')
    expect(where.params).toEqual([now.toISOString()])
  })
})
