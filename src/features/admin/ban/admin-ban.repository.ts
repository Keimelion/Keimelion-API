import { and, eq, isNull, notInArray } from 'drizzle-orm'
import { STAFF_ROLE_VALUES, UserStatuses } from '@keimelion/sdk/enums'
import { db } from '../../../db/client.js'
import { users } from '../../../db/entities/users/users.schema.js'
import {
  buildStatusOnAction,
  computeInactivityThreshold,
} from '../../../db/entities/users/users.status.js'
import type { User } from '../../../db/entities/users/users.schema.js'

// The WHERE rechecks the guards at write time: an account deleted or promoted to staff since it was
// read is left alone. Only a deletion outranks a ban in the status precedence, so banned is exact.
export async function banUserById(id: string, reason: string): Promise<User | undefined> {
  const [user] = await db
    .update(users)
    .set({ bannedAt: new Date(), banReason: reason, userStatus: UserStatuses.BANNED })
    .where(
      and(
        eq(users.id, id),
        notInArray(users.role, [...STAFF_ROLE_VALUES]),
        isNull(users.deletedAt),
      ),
    )
    .returning()

  return user
}

export async function unbanUserById(id: string): Promise<User | undefined> {
  const [user] = await db
    .update(users)
    .set({
      bannedAt: null,
      banReason: null,
      userStatus: buildStatusOnAction({
        liftsBan: true,
        inactiveBefore: computeInactivityThreshold(new Date()),
      }),
    })
    .where(and(eq(users.id, id), isNull(users.deletedAt)))
    .returning()

  return user
}
