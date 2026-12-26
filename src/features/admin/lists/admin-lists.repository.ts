import { and, count, eq, inArray, isNull, sql, type SQL } from 'drizzle-orm'
import { z } from 'zod'
import { db } from '../../../db/client.js'
import type { DbTransaction } from '../../../db/client.js'
import { lists } from '../../../db/entities/lists/lists.schema.js'
import { listUsers } from '../../../db/entities/list-users/list-users.schema.js'
import { listItems } from '../../../db/entities/list-items/list-items.schema.js'
import { itemSources } from '../../../db/entities/item-sources/item-sources.schema.js'
import { currencies } from '../../../db/entities/currencies/currencies.schema.js'
import { reservations } from '../../../db/entities/reservations/reservations.schema.js'
import { users } from '../../../db/entities/users/users.schema.js'
import { getOffset } from '../../../shared/utils/pagination.js'
import { ListUserRoles } from '@keimelion/sdk/enums'
import type { Locale, SupportedCurrency, UserRole } from '@keimelion/sdk/enums'
import { listLanguageSchema } from '@keimelion/sdk/schemas'
import type { PaginationQueryParsed, SortInput } from '@keimelion/sdk/schemas'
import {
  LIST_DEFAULT_SORT,
  LIST_SORTABLE_FIELDS,
  LIST_WITH_OWNER,
  findListById,
  findListWithOwner,
} from '../../../db/entities/lists/lists.repository.js'
import { defineEntity } from '../../../shared/db/entity-descriptor.js'
import type { List } from '../../../db/entities/lists/lists.schema.js'
import type { ListRowWithOwner } from '../../../shared/types/list.js'
import type { FilterInput } from '../../../shared/db/filter-parser.js'

const occasionTypeIdSchema = z.guid()

export const listsEntity = defineEntity({
  idColumn: lists.id,
  sortable: LIST_SORTABLE_FIELDS,
  defaultSort: LIST_DEFAULT_SORT,
  filterable: {
    id: { column: lists.id, operators: ['eq', 'in'] },
    title: { column: lists.title, operators: ['eq', 'ilike'] },
    occasionTypeId: {
      column: lists.occasionTypeId,
      operators: ['eq', 'isNull'],
      valueSchema: occasionTypeIdSchema,
    },
    isInspiration: { column: lists.isInspiration, operators: ['eq'], valueType: 'boolean' },
    language: { column: lists.language, operators: ['eq'], valueSchema: listLanguageSchema },
    createdAt: { column: lists.createdAt, operators: ['gte', 'lte', 'between'], valueType: 'date' },
    updatedAt: { column: lists.updatedAt, operators: ['gte', 'lte', 'between'], valueType: 'date' },
  },
})

export type ListsSortField = keyof typeof listsEntity.sortable

export interface ListListsFilters {
  sort?: SortInput<ListsSortField> | undefined
  genericFilters?: FilterInput[] | undefined
  ownerListIds?: string[] | undefined
}

export function findAllListsWithOwner(
  input: PaginationQueryParsed,
  filters: ListListsFilters,
): Promise<ListRowWithOwner[]> {
  const offset = getOffset(input)
  return db.query.lists.findMany({
    where: buildListsWhere(filters),
    orderBy: listsEntity.buildOrderBy(filters.sort),
    limit: input.limit,
    offset,
    with: LIST_WITH_OWNER,
  })
}

export async function countLists(filters: ListListsFilters): Promise<number> {
  const [row] = await db.select({ count: count() }).from(lists).where(buildListsWhere(filters))
  return row?.count ?? 0
}

export function findAdminListById(id: string): Promise<List | undefined> {
  return findListById(id)
}

export function findAdminListByIdWithOwner(id: string): Promise<ListRowWithOwner | undefined> {
  return findListWithOwner(id)
}

interface ListAggregateRawRow {
  listId: string
  itemCount: number
  totalEstimatedPrice: string | null
}

interface RawAggregateRow extends Record<string, unknown> {
  list_id: string
  item_count: number | string
  total_estimated_price: string | null
}

/**
 * Returns `itemCount` and an FX-normalized `totalEstimatedPrice` per list.
 *
 * Each list_item's priced sources are first averaged (grouped by the
 * source's own currency) in `item_averages_by_currency`; the LEFT JOIN
 * with `price IS NOT NULL` preserves list_items without any priced
 * source so they still contribute to `itemCount`. Each per-currency
 * average is then converted to `displayCurrency` via the USD pivot
 * `amount_in_D = amount * display.usd_rate / source.usd_rate`
 * (`usd_rate` is "units of this currency per 1 USD"), summed per list,
 * and rounded to numeric(10,2).
 *
 * Lists with zero list_items are absent; the service defaults them to
 * `{ itemCount: 0, totalEstimatedPrice: null }`. Lists with items but no
 * priced source emit `total_estimated_price = NULL`.
 */
export async function findListAggregatesByIds(
  listIds: string[],
  displayCurrency: SupportedCurrency,
): Promise<ListAggregateRawRow[]> {
  if (listIds.length === 0) return []
  const rows = await db.execute<RawAggregateRow>(sql`
    WITH item_averages_by_currency AS (
      SELECT
        ${listItems.listId} AS list_id,
        ${listItems.id} AS list_item_id,
        ${itemSources.currency} AS currency,
        AVG(${itemSources.price}) AS item_avg
      FROM ${listItems}
      LEFT JOIN ${itemSources}
        ON ${itemSources.itemId} = ${listItems.itemId}
       AND ${itemSources.price} IS NOT NULL
      WHERE ${inArray(listItems.listId, listIds)}
      GROUP BY ${listItems.listId}, ${listItems.id}, ${itemSources.currency}
    ),
    item_counts AS (
      SELECT list_id, COUNT(DISTINCT list_item_id)::int AS item_count
      FROM item_averages_by_currency
      GROUP BY list_id
    ),
    list_totals AS (
      SELECT
        iabc.list_id,
        SUM(iabc.item_avg * display.usd_rate / source.usd_rate)::numeric(10,2) AS total_estimated_price
      FROM item_averages_by_currency iabc
      JOIN ${currencies} source ON source.code = iabc.currency
      JOIN ${currencies} display ON display.code = ${displayCurrency}
      WHERE iabc.currency IS NOT NULL
      GROUP BY iabc.list_id
    )
    SELECT
      ic.list_id,
      ic.item_count,
      lt.total_estimated_price
    FROM item_counts ic
    LEFT JOIN list_totals lt ON lt.list_id = ic.list_id
  `)
  return Array.from(rows).map((row) => ({
    listId: row.list_id,
    itemCount: Number(row.item_count),
    totalEstimatedPrice: row.total_estimated_price,
  }))
}

export async function findListIdsByOwnerUserId(ownerUserId: string): Promise<string[]> {
  const rows = await db
    .select({ listId: listUsers.listId })
    .from(listUsers)
    .where(and(eq(listUsers.userId, ownerUserId), eq(listUsers.role, ListUserRoles.OWNER)))
  return rows.map((row) => row.listId)
}

export interface ListOwnerAccount {
  role: UserRole
  locale: Locale | null
}

// FOR SHARE on the owner: a concurrent role change, which unpublishes the owner's lists, waits for
// this transaction, or this read waits for it and sees the new role.
export async function lockListOwner(
  listId: string,
  tx: DbTransaction,
): Promise<ListOwnerAccount | null> {
  const [owner] = await tx
    .select({ role: users.role, locale: users.locale })
    .from(listUsers)
    .innerJoin(users, eq(users.id, listUsers.userId))
    .where(and(eq(listUsers.listId, listId), eq(listUsers.role, ListUserRoles.OWNER)))
    .for('share', { of: users })
  return owner ?? null
}

// The IS NULL condition is evaluated on the latest row version: a language set concurrently by
// another admin is never overwritten.
export async function setListLanguageIfMissing(
  listId: string,
  language: Locale,
  tx: DbTransaction,
): Promise<void> {
  await tx
    .update(lists)
    .set({ language })
    .where(and(eq(lists.id, listId), isNull(lists.language)))
}

export async function hasListReservations(listId: string, tx: DbTransaction): Promise<boolean> {
  const reservation = await tx.query.reservations.findFirst({
    where: inArray(
      reservations.listItemId,
      tx.select({ id: listItems.id }).from(listItems).where(eq(listItems.listId, listId)),
    ),
    columns: { id: true },
  })
  return reservation !== undefined
}

function buildListsWhere(filters: ListListsFilters): SQL | undefined {
  const generic = filters.genericFilters ?? []
  const genericClause = generic.length > 0 ? listsEntity.buildWhere(generic) : undefined
  const ownerClause =
    filters.ownerListIds !== undefined ? inArray(lists.id, filters.ownerListIds) : undefined
  return and(genericClause, ownerClause)
}
