import { describe, expect, it } from 'vitest'
import { ListUserRoles, ListVisibilities } from '@keimelion/sdk/enums'
import type { ListUserRole, ListVisibility } from '@keimelion/sdk/enums'
import { findInspirationCreator, isInspirationList } from './list.js'
import type { AccountState } from './user.js'

const OWNER_ID = '00000000-0000-0000-0000-000000000001'
const EDITOR_ID = '00000000-0000-0000-0000-000000000002'
const ACTION_DATE = new Date('2026-12-01')

interface OwnerRow extends AccountState {
  id: string
}

const ACTIVE_OWNER: OwnerRow = { id: OWNER_ID, deletedAt: null, bannedAt: null }

interface ListFields {
  visibility?: ListVisibility
  isInspiration?: boolean
  owner?: OwnerRow
}

function buildList(fields: ListFields = {}): {
  visibility: ListVisibility
  isInspiration: boolean
  listUsers: { userId: string; role: ListUserRole; user: OwnerRow }[]
} {
  const owner = fields.owner ?? ACTIVE_OWNER
  return {
    visibility: fields.visibility ?? ListVisibilities.PUBLIC,
    isInspiration: fields.isInspiration ?? true,
    listUsers: [
      { userId: owner.id, role: ListUserRoles.OWNER, user: owner },
      { userId: EDITOR_ID, role: ListUserRoles.EDITOR, user: { ...ACTIVE_OWNER, id: EDITOR_ID } },
    ],
  }
}

describe('inspiration lists', () => {
  it('treats a published public list of an active owner as an inspiration list, owner as creator', () => {
    const list = buildList()

    expect(isInspirationList(list)).toBe(true)
    expect(findInspirationCreator(list)).toBe(ACTIVE_OWNER)
  })

  it.each([
    { case: 'not published', fields: { isInspiration: false } },
    { case: 'private', fields: { visibility: ListVisibilities.PRIVATE } },
    {
      case: 'owned by a banned account',
      fields: { owner: { ...ACTIVE_OWNER, bannedAt: ACTION_DATE } },
    },
    {
      case: 'owned by a deleted account',
      fields: { owner: { ...ACTIVE_OWNER, deletedAt: ACTION_DATE } },
    },
  ])('does not treat a list $case as an inspiration list', ({ fields }) => {
    const list = buildList(fields)

    expect(isInspirationList(list)).toBe(false)
    expect(findInspirationCreator(list)).toBeNull()
  })
})
