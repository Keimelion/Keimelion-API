import type { DbTransaction } from '../../client.js'
import { and, asc, count, eq, getTableColumns, sql, sum } from 'drizzle-orm'
import type { SQL } from 'drizzle-orm'
import { QueryBuilder } from 'drizzle-orm/pg-core'
import type { AnyPgColumn } from 'drizzle-orm/pg-core'
import { db } from '../../client.js'
import { ListUserRoles } from '@keimelion/sdk/enums'
import { listUsers } from '../list-users/list-users.schema.js'
import { reservations } from '../reservations/reservations.schema.js'
import { listItems } from './list-items.schema.js'
import type { ListItem } from './list-items.schema.js'
import type { ListItemRowWithReservedTotal } from '../../../shared/types/item.js'

type DbOrTx = typeof db | DbTransaction

type ListItemWithConfig = NonNullable<Parameters<typeof db.query.listItems.findMany>[0]>['with']

const subqueryBuilder = new QueryBuilder()

export const LIST_ITEMS_DISPLAY_ORDER = [
  sql`${listItems.sortOrder} ASC NULLS LAST`,
  asc(listItems.createdAt),
]

export const LIST_ITEM_WITH_ITEM = {
  item: {
    with: {
      image: true,
      sources: { with: { shop: true } },
      itemCategories: { with: { category: { with: { translations: true } } } },
      itemTags: { with: { tag: true } },
    },
  },
} satisfies ListItemWithConfig

const LIST_ITEM_WITH_RESERVED_TOTAL_COLUMNS = {
  ...getTableColumns(listItems),
  quantityReservedTotal: reservedQuantityTotal(listItems.id),
}

interface InsertListItemInput {
  listId: string
  itemId: string
  quantityDesired: number
  creatorNote: string | null
  customName: string | null
  customUrl: string | null
  addedByUserId: string
}

type UpdateListItemFields = Partial<
  Pick<
    typeof listItems.$inferInsert,
    'quantityDesired' | 'creatorNote' | 'customName' | 'customUrl' | 'sortOrder'
  >
>

// Relational queries alias their tables: the correlation must use the column handed to `extras`.
export function reservedTotalExtras(listItem: { id: AnyPgColumn }): {
  quantityReservedTotal: SQL.Aliased<number>
} {
  return { quantityReservedTotal: reservedQuantityTotal(listItem.id).as('quantity_reserved_total') }
}

// How many items a list holds, whatever their desired quantities. Same alias rule as above.
export function itemCountExtras(list: { id: AnyPgColumn }): { itemCount: SQL.Aliased<number> } {
  const itemCount = subqueryBuilder
    .select({ total: count() })
    .from(listItems)
    .where(eq(listItems.listId, list.id))
  return { itemCount: sql<number>`(${itemCount})::integer`.as('item_count') }
}

export async function insertListItemIfAbsent(
  input: InsertListItemInput,
  tx: DbTransaction,
): Promise<ListItemRowWithReservedTotal | undefined> {
  const [listItem] = await tx
    .insert(listItems)
    .values(input)
    .onConflictDoNothing({ target: [listItems.listId, listItems.itemId] })
    .returning(LIST_ITEM_WITH_RESERVED_TOTAL_COLUMNS)
  return listItem
}

export function findListItemByListAndItem(
  listId: string,
  itemId: string,
  tx: DbTransaction,
): Promise<ListItem | undefined> {
  return tx.query.listItems.findFirst({
    where: and(eq(listItems.listId, listId), eq(listItems.itemId, itemId)),
  })
}

export function findListItemById(id: string): Promise<ListItem | undefined> {
  return db.query.listItems.findFirst({ where: eq(listItems.id, id) })
}

export async function findListItemOwnerUserId(
  listItemId: string,
  tx: DbOrTx,
): Promise<string | null> {
  const row = await tx.query.listItems.findFirst({
    where: eq(listItems.id, listItemId),
    columns: { id: true },
    with: {
      list: {
        columns: { id: true },
        with: {
          listUsers: {
            where: eq(listUsers.role, ListUserRoles.OWNER),
            columns: { userId: true },
            limit: 1,
          },
        },
      },
    },
  })
  return row?.list.listUsers[0]?.userId ?? null
}

export async function findListItemByIdForUpdate(
  id: string,
  tx: DbOrTx,
): Promise<ListItem | undefined> {
  const [row] = await tx.select().from(listItems).where(eq(listItems.id, id)).for('update')
  return row
}

// Two statements on purpose: a query blocked on FOR UPDATE keeps the snapshot it started with, so a
// SUM inside that same query could miss a reservation committed by the transaction holding the lock.
export async function lockListItemWithReservedTotal(
  id: string,
  tx: DbTransaction,
): Promise<ListItemRowWithReservedTotal | undefined> {
  const listItem = await findListItemByIdForUpdate(id, tx)
  if (!listItem) return undefined
  return { ...listItem, quantityReservedTotal: await sumReservedQuantity(id, tx) }
}

export async function updateListItem(
  id: string,
  input: UpdateListItemFields,
  tx: DbOrTx = db,
): Promise<ListItemRowWithReservedTotal | undefined> {
  const [listItem] = await tx
    .update(listItems)
    .set(input)
    .where(eq(listItems.id, id))
    .returning(LIST_ITEM_WITH_RESERVED_TOTAL_COLUMNS)
  return listItem
}

export async function deleteListItem(id: string): Promise<ListItem | undefined> {
  const [listItem] = await db.delete(listItems).where(eq(listItems.id, id)).returning()
  return listItem
}

async function sumReservedQuantity(listItemId: string, tx: DbTransaction): Promise<number> {
  const [row] = await tx
    .select({ total: reservedQuantityTotal(listItems.id) })
    .from(listItems)
    .where(eq(listItems.id, listItemId))
  return row?.total ?? 0
}

function reservedQuantityTotal(listItemId: AnyPgColumn): SQL<number> {
  const bookedQuantities = subqueryBuilder
    .select({ total: sum(reservations.quantityBooked) })
    .from(reservations)
    .where(eq(reservations.listItemId, listItemId))
  return sql<number>`coalesce(${bookedQuantities}, 0)::integer`
}
