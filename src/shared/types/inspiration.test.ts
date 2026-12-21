import { afterEach, describe, expect, it } from 'vitest'
import { ListUserRoles, UserRoles } from '@keimelion/sdk/enums'
import type { ListUserRole, UserRole } from '@keimelion/sdk/enums'
import { env } from '../../config/env.js'
import { findInspirationCreator, isInspirationList } from './list.js'
import type { InspirationOwner } from './list.js'

const OWNER_ID = '00000000-0000-0000-0000-000000000001'
const EDITOR_ID = '00000000-0000-0000-0000-000000000002'
const OFFICIAL_ID = '00000000-0000-0000-0000-0000000000a1'
const ACTION_DATE = new Date('2026-12-01')

interface OwnerRow extends InspirationOwner {
  id: string
}

function buildOwner(role: UserRole, overrides: Partial<OwnerRow> = {}): OwnerRow {
  return { id: OWNER_ID, role, deletedAt: null, bannedAt: null, ...overrides }
}

function buildList(
  owner: OwnerRow,
  isInspiration: boolean,
): {
  isInspiration: boolean
  listUsers: { userId: string; role: ListUserRole; user: OwnerRow }[]
} {
  return {
    isInspiration,
    listUsers: [
      { userId: owner.id, role: ListUserRoles.OWNER, user: owner },
      {
        userId: EDITOR_ID,
        role: ListUserRoles.EDITOR,
        user: buildOwner(UserRoles.CREATOR, { id: EDITOR_ID }),
      },
    ],
  }
}

describe('inspiration lists', () => {
  afterEach(() => {
    env.INSPIRATION_OWNER_USER_ID = null
  })

  it('treats a published list of an active creator as an inspiration list with its creator', () => {
    const owner = buildOwner(UserRoles.CREATOR)
    const list = buildList(owner, true)

    expect(isInspirationList(list)).toBe(true)
    expect(findInspirationCreator(list)).toBe(owner)
  })

  it.each([
    { case: 'not published', owner: buildOwner(UserRoles.CREATOR), isInspiration: false },
    { case: 'owned by a regular user', owner: buildOwner(UserRoles.USER), isInspiration: true },
    { case: 'owned by an admin', owner: buildOwner(UserRoles.ADMIN), isInspiration: true },
    {
      case: 'owned by a banned creator',
      owner: buildOwner(UserRoles.CREATOR, { bannedAt: ACTION_DATE }),
      isInspiration: true,
    },
    {
      case: 'owned by a deleted creator',
      owner: buildOwner(UserRoles.CREATOR, { deletedAt: ACTION_DATE }),
      isInspiration: true,
    },
  ])('does not treat a list $case as an inspiration list', ({ owner, isInspiration }) => {
    const list = buildList(owner, isInspiration)

    expect(isInspirationList(list)).toBe(false)
    expect(findInspirationCreator(list)).toBeNull()
  })

  it('ignores the column on a list of the official account, which has no creator', () => {
    env.INSPIRATION_OWNER_USER_ID = OFFICIAL_ID
    const official = buildOwner(UserRoles.CREATOR, { id: OFFICIAL_ID })

    expect(isInspirationList(buildList(official, false))).toBe(true)
    expect(findInspirationCreator(buildList(official, true))).toBeNull()
  })
})
