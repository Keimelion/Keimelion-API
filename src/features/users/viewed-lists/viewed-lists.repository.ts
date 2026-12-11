import { and, count, desc, eq, inArray } from 'drizzle-orm'
import type { SQL } from 'drizzle-orm'
import { ListUserRoles, ListVisibilities } from '@keimelion/sdk/enums'
import type { PaginationQueryParsed } from '@keimelion/sdk/schemas'
import { db } from '../../../db/client.js'
import { selectListIdsWithActiveOwner } from '../../../db/entities/list-users/list-users.repository.js'
import { listUsers } from '../../../db/entities/list-users/list-users.schema.js'
import { PUBLIC_LIST_HYDRATION } from '../../../db/entities/lists/lists.repository.js'
import { lists } from '../../../db/entities/lists/lists.schema.js'
import type { PublicListRow } from '../../../shared/types/list.js'
import { getOffset } from '../../../shared/utils/pagination.js'

interface ViewedListRow {
  list: PublicListRow
}

// A viewer row's updatedAt is the last time the user opened the list.
export function findViewedLists(
  userId: string,
  pagination: PaginationQueryParsed,
): Promise<ViewedListRow[]> {
  return db.query.listUsers.findMany({
    where: viewedListsWhere(userId),
    orderBy: [desc(listUsers.updatedAt), desc(listUsers.id)],
    limit: pagination.limit,
    offset: getOffset(pagination),
    columns: {},
    with: { list: { with: PUBLIC_LIST_HYDRATION } },
  })
}

export async function countViewedLists(userId: string): Promise<number> {
  const [row] = await db.select({ count: count() }).from(listUsers).where(viewedListsWhere(userId))
  return row?.count ?? 0
}

// Same visibility rule as any visitor (isListVisibleTo): public, with an active owner.
function viewedListsWhere(userId: string): SQL | undefined {
  const publicListIds = db
    .select({ id: lists.id })
    .from(lists)
    .where(eq(lists.visibility, ListVisibilities.PUBLIC))
  return and(
    eq(listUsers.userId, userId),
    eq(listUsers.role, ListUserRoles.VIEWER),
    inArray(listUsers.listId, publicListIds),
    inArray(listUsers.listId, selectListIdsWithActiveOwner()),
  )
}
