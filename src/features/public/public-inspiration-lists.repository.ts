import { and, desc, eq, inArray } from 'drizzle-orm'
import { ListUserRoles, ListVisibilities } from '@keimelion/sdk/enums'
import { db } from '../../db/client.js'
import { LIST_ITEMS_DISPLAY_ORDER } from '../../db/entities/list-items/list-items.repository.js'
import { selectListIdsWithActiveOwner } from '../../db/entities/list-users/list-users.repository.js'
import { listUsers } from '../../db/entities/list-users/list-users.schema.js'
import type { InspirationListRow } from '../../shared/types/list.js'

// Mirrors isInspirationList: keep both predicates aligned.
export function findInspirationLists(): Promise<InspirationListRow[]> {
  return db.query.lists.findMany({
    where: (list) =>
      and(
        eq(list.visibility, ListVisibilities.PUBLIC),
        eq(list.isInspiration, true),
        inArray(list.id, selectListIdsWithActiveOwner()),
      ),
    orderBy: (list) => [desc(list.createdAt)],
    with: {
      listUsers: {
        where: eq(listUsers.role, ListUserRoles.OWNER),
        columns: { userId: true, role: true },
        with: {
          user: {
            columns: { id: true, username: true, deletedAt: true, bannedAt: true },
            with: { avatarImage: true },
          },
        },
      },
      coverImage: true,
      occasionType: { with: { translations: true } },
      listItems: {
        orderBy: LIST_ITEMS_DISPLAY_ORDER,
        columns: { id: true },
        with: { item: { columns: { id: true }, with: { image: true } } },
      },
    },
  })
}
