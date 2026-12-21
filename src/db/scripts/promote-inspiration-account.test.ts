import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Mock } from 'vitest'
import { db } from '../client.js'
import { lists } from '../entities/lists/lists.schema.js'
import { users } from '../entities/users/users.schema.js'
import { makeAdminUser } from '../../shared/test/fixtures/users.js'
import { promoteInspirationAccount } from './promote-inspiration-account.js'

const ACCOUNT = makeAdminUser({
  id: '00000000-0000-0000-0000-0000000000a1',
  role: 'user',
  username: 'keimelion',
})

interface UpdateMocks {
  update: Mock
  userSet: Mock
  listsSet: Mock
}

function mockWrites(publishedListIds: string[]): UpdateMocks {
  const ownedListIds = { from: vi.fn().mockReturnThis(), where: vi.fn().mockReturnThis() }
  vi.mocked(db.select).mockReturnValueOnce(ownedListIds as never)
  const userSet = vi.fn(() => ({
    where: vi.fn(() => ({
      returning: vi.fn().mockResolvedValue([{ ...ACCOUNT, role: 'creator' }]),
    })),
  }))
  const listsSet = vi.fn(() => ({
    where: vi.fn(() => ({
      returning: vi.fn().mockResolvedValue(publishedListIds.map((id) => ({ id }))),
    })),
  }))
  const update = vi
    .fn()
    .mockReturnValueOnce({ set: userSet })
    .mockReturnValueOnce({ set: listsSet })
  vi.mocked(db.transaction).mockImplementationOnce(async (callback) =>
    callback({
      update,
      delete: vi.fn().mockReturnValue({ where: vi.fn().mockResolvedValue([]) }),
    } as never),
  )
  return { update, userSet, listsSet }
}

describe('promoteInspirationAccount', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('turns the account into a creator and publishes its public lists in one transaction', async () => {
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(ACCOUNT)
    const { update, userSet, listsSet } = mockWrites(['l1', 'l2'])

    const promotion = await promoteInspirationAccount(ACCOUNT.id)

    expect(promotion).toEqual({ publishedListCount: 2, isRoleChanged: true })
    expect(db.transaction).toHaveBeenCalledOnce()
    expect(update).toHaveBeenNthCalledWith(1, users)
    expect(userSet).toHaveBeenCalledWith({ role: 'creator' })
    expect(update).toHaveBeenNthCalledWith(2, lists)
    expect(listsSet).toHaveBeenCalledWith({ isInspiration: true })
  })

  it('is idempotent on an account that is already a creator: sessions are kept', async () => {
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce({ ...ACCOUNT, role: 'creator' })
    mockWrites(['l1'])

    const promotion = await promoteInspirationAccount(ACCOUNT.id)

    expect(promotion).toEqual({ publishedListCount: 1, isRoleChanged: false })
  })

  it.each([
    ['does not exist', undefined],
    ['is deleted', { ...ACCOUNT, deletedAt: new Date('2026-12-01') }],
  ])('refuses an account that %s and writes nothing', async (_case, row) => {
    vi.mocked(db.query.users.findFirst).mockResolvedValueOnce(row)

    expect(await promoteInspirationAccount(ACCOUNT.id)).toBeNull()
    expect(db.transaction).not.toHaveBeenCalled()
  })
})
