import { and, count, desc, eq, exists, inArray, max, sql } from 'drizzle-orm'
import type { SQL } from 'drizzle-orm'
import { ListUserRoles, ListVisibilities } from '@keimelion/sdk/enums'
import { db } from '../../db/client.js'
import { listItems } from '../../db/entities/list-items/list-items.schema.js'
import { LIST_ITEMS_DISPLAY_ORDER } from '../../db/entities/list-items/list-items.repository.js'
import { listUsers } from '../../db/entities/list-users/list-users.schema.js'
import { lists } from '../../db/entities/lists/lists.schema.js'
import { occasionTypes } from '../../db/entities/occasion-types/occasion-types.schema.js'
import type { InspirationListRow } from '../../shared/types/list.js'

export { findUserById } from '../../db/entities/users/users.repository.js'
export { findActiveOccasionTypesWithTranslations } from '../../db/entities/occasion-types/occasion-types.repository.js'

type ListWithConfig = NonNullable<Parameters<typeof db.query.lists.findMany>[0]>['with']

type ListColumns = Pick<typeof lists, 'id' | 'visibility'>

interface PublishedListsFilter {
  occasionSlug: string | undefined
  limit: number
}

export interface PublishedListsOfOccasion {
  occasionTypeId: string | null
  listCount: number
  updatedAt: Date | null
}

const INSPIRATION_LIST_HYDRATION = {
  occasionType: { with: { translations: true } },
  listTags: { with: { tag: true } },
  listItems: {
    orderBy: LIST_ITEMS_DISPLAY_ORDER,
    columns: { id: true, updatedAt: true },
    with: {
      item: {
        columns: { id: true },
        with: { image: true, sources: { columns: { price: true, currency: true } } },
      },
    },
  },
} satisfies ListWithConfig

export function findPublishedListsOwnedBy(
  ownerUserId: string,
  { occasionSlug, limit }: PublishedListsFilter,
): Promise<InspirationListRow[]> {
  return db.query.lists.findMany({
    // The callback table is the query's alias: the correlated subquery must reference it, not the raw table.
    where: (list) =>
      and(
        isPublishedBy(list, ownerUserId),
        occasionSlug === undefined
          ? undefined
          : inArray(list.occasionTypeId, selectActiveOccasionTypeId(occasionSlug)),
      ),
    orderBy: (list) => [desc(list.createdAt)],
    limit,
    with: INSPIRATION_LIST_HYDRATION,
  })
}

export function findPublishedListBySlug(
  ownerUserId: string,
  slug: string,
): Promise<InspirationListRow | undefined> {
  return db.query.lists.findFirst({
    where: (list) => and(eq(list.slug, slug), isPublishedBy(list, ownerUserId)),
    with: INSPIRATION_LIST_HYDRATION,
  })
}

export function summarizePublishedListsByOccasion(
  ownerUserId: string,
): Promise<PublishedListsOfOccasion[]> {
  const lastChange = sql`GREATEST(${lists.updatedAt}, (${selectLastItemChange()}))`
  return db
    .select({
      occasionTypeId: lists.occasionTypeId,
      listCount: count(),
      updatedAt: max(lastChange).mapWith(lists.updatedAt),
    })
    .from(lists)
    .where(isPublishedBy(lists, ownerUserId))
    .groupBy(lists.occasionTypeId)
}

function selectLastItemChange(): SQL {
  return sql`SELECT MAX(${listItems.updatedAt}) FROM ${listItems} WHERE ${listItems.listId} = ${lists.id}`
}

function selectActiveOccasionTypeId(slug: string) {
  return db
    .select({ id: occasionTypes.id })
    .from(occasionTypes)
    .where(and(eq(occasionTypes.slug, slug), eq(occasionTypes.isActive, true)))
}

function isPublishedBy(list: ListColumns, ownerUserId: string): SQL | undefined {
  return and(eq(list.visibility, ListVisibilities.PUBLIC), isOwnedBy(list.id, ownerUserId))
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
