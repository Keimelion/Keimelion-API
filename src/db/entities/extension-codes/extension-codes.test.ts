import { describe, it, expect, vi, beforeEach } from 'vitest'
import { db } from '../../client.js'
import { deleteExpiredExtensionCodes } from './extension-codes.repository.js'

describe('deleteExpiredExtensionCodes', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('returns the count of deleted rows', async () => {
    const deletedRows = [
      { id: '00000000-0000-0000-0000-000000000001' },
      { id: '00000000-0000-0000-0000-000000000002' },
    ]
    vi.mocked(db.delete).mockReturnValueOnce({
      where: vi.fn().mockReturnValueOnce({
        returning: vi.fn().mockResolvedValueOnce(deletedRows),
      }),
    } as never)

    const count = await deleteExpiredExtensionCodes()

    expect(count).toBe(2)
    expect(vi.mocked(db.delete)).toHaveBeenCalledOnce()
  })
})
