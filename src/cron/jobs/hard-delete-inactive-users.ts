import { env } from '../../config/env.js'
import { db } from '../../db/client.js'
import {
  findUsersEligibleForHardDelete,
  hardDeleteUser,
  insertDeletionAudit,
} from '../../db/entities/users/users.repository.js'
import type { User } from '../../db/entities/users/users.schema.js'
import type { DeletionReason } from '@keimelion/sdk/enums'
import { reconcileListItemsForUserHardDelete } from '../../features/reservations/reservations.service.js'
import { logger } from '../../shared/utils/logger.js'
import { createCronJob } from '../create-cron-job.js'

const USER_HARD_DELETE_SCHEDULE = '40 * * * *'

async function runHardDelete(): Promise<number> {
  const eligibleUsers = await findUsersEligibleForHardDelete(env.USER_HARD_DELETE_GRACE_DAYS)
  let deletedCount = 0

  for (const { user, reason } of eligibleUsers) {
    const succeeded = await processUser(user, reason)
    if (succeeded) deletedCount++
  }

  return deletedCount
}

async function processUser(user: User, reason: DeletionReason): Promise<boolean> {
  try {
    await db.transaction(async (tx) => {
      await insertDeletionAudit(tx, {
        userId: user.id,
        email: user.email,
        deletedAt: user.deletedAt,
        reason,
      })
      await reconcileListItemsForUserHardDelete(user.id, tx)
      await hardDeleteUser(user.id, tx)
    })
    return true
  } catch (error) {
    logger.error({ error }, 'Failed to hard-delete user')
    return false
  }
}

export const hardDeleteInactiveUsers = createCronJob({
  name: 'Hard-delete inactive users',
  schedule: USER_HARD_DELETE_SCHEDULE,
  run: runHardDelete,
})
