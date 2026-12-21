import { UserRoles } from '@keimelion/sdk/enums'
import { db } from '../client.js'
import { publishPublicListsOwnedBy } from '../entities/lists/lists.repository.js'
import { findUserById, updateUserRole } from '../entities/users/users.repository.js'
import { revokeAllUserSessions } from '../../shared/db/user-sessions.js'

export interface InspirationAccountPromotion {
  publishedListCount: number
  isRoleChanged: boolean
}

// One-off (KEI-286): the account of the former INSPIRATION_OWNER_USER_ID becomes a creator whose
// public lists are published, like any creator's. Idempotent; null when the account does not exist.
export async function promoteInspirationAccount(
  userId: string,
): Promise<InspirationAccountPromotion | null> {
  const user = await findUserById(userId)
  if (user?.deletedAt !== null) return null

  const isRoleChanged = user.role !== UserRoles.CREATOR
  return db.transaction(async (tx) => {
    const promoted = await updateUserRole(userId, UserRoles.CREATOR, tx)
    if (!promoted) throw new Error('The account was deleted during the promotion')
    if (isRoleChanged) await revokeAllUserSessions(userId, tx)
    const publishedListCount = await publishPublicListsOwnedBy(userId, tx)
    return { publishedListCount, isRoleChanged }
  })
}
