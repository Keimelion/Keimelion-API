import { and, desc, eq, exists, inArray, or } from 'drizzle-orm'
import type { SQL } from 'drizzle-orm'
import { ListUserRoles, ListVisibilities, UserRoles } from '@keimelion/sdk/enums'
import { db } from '../../db/client.js'
import { LIST_ITEMS_DISPLAY_ORDER } from '../../db/entities/list-items/list-items.repository.js'
import { listUsers } from '../../db/entities/list-users/list-users.schema.js'
import { selectActiveAccountIds } from '../../db/entities/users/users.repository.js'
import { users } from '../../db/entities/users/users.schema.js'
import type { lists } from '../../db/entities/lists/lists.schema.js'
import type { InspirationListRow } from '../../shared/types/list.js'

// Mirrors isInspirationList: keep both predicates aligned.
export function findInspirationLists(
  officialOwnerUserId: string | null,
): Promise<InspirationListRow[]> {
  return db.query.lists.findMany({
    // The callback table is the query's alias: the correlated subquery must reference it, not the raw table.
    where: (list) =>
      and(
        eq(list.visibility, ListVisibilities.PUBLIC),
        hasInspirationOwner(list.id, list.isInspiration, officialOwnerUserId),
      ),
    orderBy: (list) => [desc(list.createdAt)],
    with: {
      listUsers: {
        where: eq(listUsers.role, ListUserRoles.OWNER),
        columns: { userId: true, role: true },
        with: {
          user: {
            columns: { id: true, username: true, role: true, deletedAt: true, bannedAt: true },
            with: { avatarImage: true },
          },
        },
      },
      occasionType: { with: { translations: true } },
      listItems: {
        orderBy: LIST_ITEMS_DISPLAY_ORDER,
        columns: { id: true },
        with: { item: { columns: { id: true }, with: { image: true } } },
      },
    },
  })
}

function hasInspirationOwner(
  listId: typeof lists.id,
  isInspiration: typeof lists.isInspiration,
  officialOwnerUserId: string | null,
): SQL {
  const isPublishedCreatorList = and(eq(isInspiration, true), eq(users.role, UserRoles.CREATOR))
  return exists(
    db
      .select({ id: listUsers.id })
      .from(listUsers)
      .innerJoin(users, eq(users.id, listUsers.userId))
      .where(
        and(
          eq(listUsers.listId, listId),
          eq(listUsers.role, ListUserRoles.OWNER),
          inArray(listUsers.userId, selectActiveAccountIds()),
          officialOwnerUserId === null
            ? isPublishedCreatorList
            : or(eq(users.id, officialOwnerUserId), isPublishedCreatorList),
        ),
      ),
  )
}
