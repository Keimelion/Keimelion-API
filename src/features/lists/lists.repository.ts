import { and, count, eq, inArray, sql, type SQL } from 'drizzle-orm'
import { db } from '../../db/client.js'
import type { DbTransaction } from '../../db/client.js'
import { lists } from '../../db/entities/lists/lists.schema.js'
import {
  LIST_DEFAULT_SORT,
  LIST_SORTABLE_FIELDS,
  LIST_WITH_OWNER,
} from '../../db/entities/lists/lists.repository.js'
import { listUsers } from '../../db/entities/list-users/list-users.schema.js'
import { listItems } from '../../db/entities/list-items/list-items.schema.js'
import {
  LIST_ITEM_WITH_ITEM,
  LIST_ITEMS_DISPLAY_ORDER,
  itemCountExtras,
  reservedTotalExtras,
} from '../../db/entities/list-items/list-items.repository.js'
import { getOffset } from '../../shared/utils/pagination.js'
import { CONTRIBUTOR_ROLE_VALUES } from '@keimelion/sdk/enums'
import type { PaginationQueryParsed, SortInput } from '@keimelion/sdk/schemas'
import { defineEntity } from '../../shared/db/entity-descriptor.js'
import type { ContributorListItemRow, ListRowWithOwner } from '../../shared/types/list.js'

export const userListsEntity = defineEntity({
  idColumn: lists.id,
  sortable: LIST_SORTABLE_FIELDS,
  defaultSort: LIST_DEFAULT_SORT,
  filterable: {},
})

export type UserListsSortField = keyof typeof userListsEntity.sortable

export interface ListRowWithItemCount extends ListRowWithOwner {
  itemCount: number
}

export async function findListsAccessibleBy(
  userId: string,
  pagination: PaginationQueryParsed,
  sort: SortInput<UserListsSortField> | undefined,
): Promise<ListRowWithItemCount[]> {
  const offset = getOffset(pagination)
  return db.query.lists.findMany({
    where: accessibleListsWhere(userId),
    orderBy: userListsEntity.buildOrderBy(sort),
    limit: pagination.limit,
    offset,
    extras: itemCountExtras,
    with: LIST_WITH_OWNER,
  })
}

export async function countListsAccessibleBy(userId: string): Promise<number> {
  const [row] = await db.select({ count: count() }).from(lists).where(accessibleListsWhere(userId))
  return row?.count ?? 0
}

export function findListItemsWithAddedBy(listId: string): Promise<ContributorListItemRow[]> {
  return db.query.listItems.findMany({
    where: eq(listItems.listId, listId),
    orderBy: LIST_ITEMS_DISPLAY_ORDER,
    extras: reservedTotalExtras,
    with: {
      ...LIST_ITEM_WITH_ITEM,
      addedByUser: { columns: { id: true, username: true }, with: { avatarImage: true } },
    },
  })
}

export async function lockListItemIds(listId: string, tx: DbTransaction): Promise<string[]> {
  const rows = await tx
    .select({ id: listItems.id })
    .from(listItems)
    .where(eq(listItems.listId, listId))
    .for('no key update')
  return rows.map((row) => row.id)
}

export async function updateListItemSortOrders(
  listId: string,
  orderedIds: readonly string[],
  tx: DbTransaction,
): Promise<void> {
  const positionCases = sql.join(
    orderedIds.map((id, position) => sql`WHEN ${id}::uuid THEN ${position}::integer`),
    sql` `,
  )
  await tx
    .update(listItems)
    .set({ sortOrder: sql`CASE ${listItems.id} ${positionCases} END` })
    .where(and(eq(listItems.listId, listId), inArray(listItems.id, [...orderedIds])))
}

function accessibleListsWhere(userId: string): SQL | undefined {
  const accessibleListIds = db
    .select({ id: listUsers.listId })
    .from(listUsers)
    .where(and(eq(listUsers.userId, userId), inArray(listUsers.role, [...CONTRIBUTOR_ROLE_VALUES])))
  return inArray(lists.id, accessibleListIds)
}

export type DuplicableListItem = Pick<
  typeof listItems.$inferSelect,
  'itemId' | 'quantityDesired' | 'creatorNote' | 'customName' | 'customUrl'
>

export type InsertListItem = typeof listItems.$inferInsert

export function findListItemsToDuplicate(listId: string): Promise<DuplicableListItem[]> {
  return db.query.listItems.findMany({
    where: eq(listItems.listId, listId),
    orderBy: LIST_ITEMS_DISPLAY_ORDER,
    columns: {
      itemId: true,
      quantityDesired: true,
      creatorNote: true,
      customName: true,
      customUrl: true,
    },
  })
}

export async function insertListItems(rows: InsertListItem[], tx: DbTransaction): Promise<void> {
  if (rows.length === 0) return
  await tx.insert(listItems).values(rows)
}
