import { and, desc, eq, exists, isNull } from 'drizzle-orm'
import type { SQL } from 'drizzle-orm'
import { ListStatuses, ListUserRoles, ListVisibilities } from '@keimelion/sdk/enums'
import { db } from '../../db/client.js'
import { LIST_ITEMS_DISPLAY_ORDER } from '../../db/entities/list-items/list-items.repository.js'
import { listUsers } from '../../db/entities/list-users/list-users.schema.js'
import type { lists } from '../../db/entities/lists/lists.schema.js'
import type { InspirationListRow } from '../../shared/types/list.js'

export { findUserById } from '../../db/entities/users/users.repository.js'

export function findPublishedListsOwnedBy(
  ownerUserId: string,
  limit: number,
): Promise<InspirationListRow[]> {
  return db.query.lists.findMany({
    // The callback table is the query's alias: the correlated subquery must reference it, not the raw table.
    where: (list) =>
      and(
        isNull(list.deletedAt),
        eq(list.listStatus, ListStatuses.ACTIVE),
        eq(list.visibility, ListVisibilities.PUBLIC),
        isOwnedBy(list.id, ownerUserId),
      ),
    orderBy: (list) => [desc(list.createdAt)],
    limit,
    with: {
      occasionType: { with: { translations: true } },
      listItems: {
        orderBy: LIST_ITEMS_DISPLAY_ORDER,
        columns: { id: true },
        with: { item: { columns: { id: true }, with: { image: true } } },
      },
    },
  })
}

function isOwnedBy(listId: typeof lists.id, ownerUserId: string): SQL {
  return exists(
    db
      .select({ id: listUsers.id })
      .from(listUsers)
      .where(
        and(
          eq(listUsers.listId, listId),
          eq(listUsers.userId, ownerUserId),
          eq(listUsers.role, ListUserRoles.OWNER),
        ),
      ),
  )
}
