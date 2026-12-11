import { describe, it, expect } from 'vitest'
import { ListUserRoles, ListVisibilities } from '@keimelion/sdk/enums'
import type { ListUserRole, ListVisibility } from '@keimelion/sdk/enums'
import { hasActiveOwner, isListVisibleTo } from './list.js'
import { isActiveAccount } from './user.js'
import type { AccountState } from './user.js'

const OWNER_ID = '00000000-0000-0000-0000-000000000001'
const EDITOR_ID = '00000000-0000-0000-0000-000000000002'
const VISITOR_ID = '00000000-0000-0000-0000-000000000003'
const VIEWER_ID = '00000000-0000-0000-0000-000000000004'
const BAN_DATE = new Date('2026-12-01')

const ACTIVE: AccountState = { deletedAt: null, bannedAt: null }
const BANNED: AccountState = { deletedAt: null, bannedAt: BAN_DATE }
const DELETED: AccountState = { deletedAt: BAN_DATE, bannedAt: null }

interface Member {
  userId: string
  role: ListUserRole
  user: AccountState | null
}

function buildList(
  owner: AccountState | null,
  visibility: ListVisibility = ListVisibilities.PUBLIC,
): {
  visibility: ListVisibility
  listUsers: Member[]
} {
  return {
    visibility,
    listUsers: [
      { userId: OWNER_ID, role: ListUserRoles.OWNER, user: owner },
      { userId: EDITOR_ID, role: ListUserRoles.EDITOR, user: ACTIVE },
      { userId: VIEWER_ID, role: ListUserRoles.VIEWER, user: ACTIVE },
    ],
  }
}

describe('isActiveAccount', () => {
  it.each([
    ['an active account', ACTIVE, true],
    ['a banned account', BANNED, false],
    ['a deleted account', DELETED, false],
    ['a missing account', null, false],
    ['an unknown account', undefined, false],
  ])('is %s → %s', (_label, account, expected) => {
    expect(isActiveAccount(account)).toBe(expected)
  })
})

describe('isListVisibleTo with a shadow-banned owner', () => {
  it('hides a public list from guests and other accounts when its owner is banned', () => {
    const list = buildList(BANNED)

    expect(isListVisibleTo(list, null)).toBe(false)
    expect(isListVisibleTo(list, VISITOR_ID)).toBe(false)
    expect(hasActiveOwner(list.listUsers)).toBe(false)
  })

  it('hides a public list whose owner account is gone', () => {
    expect(isListVisibleTo(buildList(null), null)).toBe(false)
    expect(isListVisibleTo(buildList(DELETED), null)).toBe(false)
  })

  it('gives a viewer the rights of any visitor', () => {
    expect(isListVisibleTo(buildList(ACTIVE), VIEWER_ID)).toBe(true)
    expect(isListVisibleTo(buildList(BANNED), VIEWER_ID)).toBe(false)
    expect(isListVisibleTo(buildList(ACTIVE, ListVisibilities.PRIVATE), VIEWER_ID)).toBe(false)
  })

  it('keeps the list visible to its owner and editors', () => {
    expect(isListVisibleTo(buildList(BANNED), EDITOR_ID)).toBe(true)
    expect(isListVisibleTo(buildList(ACTIVE, ListVisibilities.PRIVATE), EDITOR_ID)).toBe(true)
  })

  it('shows the public list again once the owner is unbanned', () => {
    expect(isListVisibleTo(buildList(ACTIVE), null)).toBe(true)
  })

  it('keeps a private list hidden from non-members whatever the owner state', () => {
    expect(isListVisibleTo(buildList(ACTIVE, ListVisibilities.PRIVATE), VISITOR_ID)).toBe(false)
  })
})
