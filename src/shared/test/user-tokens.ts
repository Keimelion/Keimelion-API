import type { User } from '../../db/entities/users/users.schema.js'
import { vi } from 'vitest'
import type { Mock } from 'vitest'
import type { SQL } from 'drizzle-orm'
import { db } from '../../db/client.js'
import type { NewUserToken } from '../../db/entities/user-tokens/user-tokens.repository.js'
import type { UserTokenRowWithUser } from '../types/user-token.js'

// src/shared/test/setup.ts replaces the client by mocks. vi.mocked(db) on the whole client makes tsc
// instantiate every Drizzle type.
interface DbMock {
  insert: Mock
  select: Mock
  query: { userTokens: { findFirst: Mock } }
}

const dbMock = db as unknown as DbMock

interface UserTokenConflict {
  target: unknown
  set: Pick<NewUserToken, 'tokenHash' | 'expiresAt'>
  setWhere?: SQL
}

interface UserTokenSaveSpies {
  valuesSpy: Mock<(token: NewUserToken) => unknown>
  conflictSpy: Mock<(conflict: UserTokenConflict) => unknown>
}

// The next db.insert is the upsert of a user token. isSaved false: the previous token is kept.
export function mockUserTokenSave(isSaved = true): UserTokenSaveSpies {
  const conflictSpy = vi.fn((_conflict: UserTokenConflict) => ({
    returning: () => Promise.resolve(isSaved ? [{ userId: 'saved' }] : []),
  }))
  const valuesSpy = vi.fn((_token: NewUserToken) => ({ onConflictDoUpdate: conflictSpy }))
  dbMock.insert.mockReturnValueOnce({ values: valuesSpy })
  return { valuesSpy, conflictSpy }
}

// The next db.select is the lock of an account. Null: no account matches the condition.
export function mockUserLock(userId: string | null): Mock<(condition: SQL) => unknown> {
  return mockRowLock(userId === null ? null : { id: userId })
}

export function mockMailRecipientLock(
  recipient: Pick<User, 'id' | 'email' | 'username'>,
): Mock<(condition: SQL) => unknown> {
  return mockRowLock(recipient)
}

function mockRowLock(row: Partial<User> | null): Mock<(condition: SQL) => unknown> {
  const lock = (): Promise<Partial<User>[]> => Promise.resolve(row ? [row] : [])
  const whereSpy = vi.fn((_condition: SQL) => ({ for: lock }))
  dbMock.select.mockReturnValueOnce({ from: () => ({ where: whereSpy }) })
  return whereSpy
}

export function mockUserTokenLookup(token: UserTokenRowWithUser | undefined): void {
  dbMock.query.userTokens.findFirst.mockResolvedValueOnce(token)
}
