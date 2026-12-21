import type { DbTransaction } from '../../client.js'
import { and, asc, eq, inArray } from 'drizzle-orm'
import type { AnyColumn } from 'drizzle-orm'
import { CONTRIBUTOR_ROLE_VALUES, ListVisibilities } from '@keimelion/sdk/enums'
import type { LIST_SORT_FIELDS } from '@keimelion/sdk/schemas'
import { db } from '../../client.js'
import { pickDefined } from '../../../shared/utils/partial-update.js'
import { listUsers } from '../list-users/list-users.schema.js'
import { selectListIdsOwnedBy } from '../list-users/list-users.repository.js'
import {
  LIST_ITEM_WITH_ITEM,
  LIST_ITEMS_DISPLAY_ORDER,
  reservedTotalExtras,
} from '../list-items/list-items.repository.js'
import { lists } from './lists.schema.js'
import type { ListRowWithOwner, PublicListRow } from '../../../shared/types/list.js'
import type { List } from './lists.schema.js'

// Hydrates the owner and the editors so callers can treat `row.listUsers` as the full membership
// array (e.g. `.some(…)` on it is safe). Owner-only filtering is done at the mapper level
// via `findOwnerUser`. Viewers are left out: they are never shown to the members, and a popular
// list would load all of them.
export const LIST_WITH_OWNER = {
  listUsers: {
    where: inArray(listUsers.role, [...CONTRIBUTOR_ROLE_VALUES]),
    orderBy: [asc(listUsers.createdAt)],
    with: { user: { with: { avatarImage: true } } },
  },
  listTags: {
    with: { tag: true },
  },
} satisfies ListWithOwnerConfig

type ListWithOwnerConfig = NonNullable<Parameters<typeof db.query.lists.findFirst>[0]>['with']

export const LIST_SORTABLE_FIELDS = {
  createdAt: lists.createdAt,
  updatedAt: lists.updatedAt,
  title: lists.title,
  eventDate: lists.eventDate,
} as const satisfies Record<(typeof LIST_SORT_FIELDS)[number], AnyColumn>

export const LIST_DEFAULT_SORT = [{ field: 'createdAt' as const, direction: 'desc' as const }]

export function findListWithOwner(id: string): Promise<ListRowWithOwner | undefined> {
  return db.query.lists.findFirst({
    where: eq(lists.id, id),
    with: LIST_WITH_OWNER,
  })
}

export function findListWithOwnerBySlug(slug: string): Promise<ListRowWithOwner | undefined> {
  return db.query.lists.findFirst({
    where: eq(lists.slug, slug),
    with: LIST_WITH_OWNER,
  })
}

export const PUBLIC_LIST_HYDRATION = {
  ...LIST_WITH_OWNER,
  listItems: {
    orderBy: LIST_ITEMS_DISPLAY_ORDER,
    extras: reservedTotalExtras,
    with: LIST_ITEM_WITH_ITEM,
  },
} satisfies ListWithOwnerConfig

export function findListBySlug(slug: string): Promise<PublicListRow | undefined> {
  return db.query.lists.findFirst({
    where: eq(lists.slug, slug),
    with: PUBLIC_LIST_HYDRATION,
  })
}

export type InsertList = Pick<
  typeof lists.$inferInsert,
  'title' | 'slug' | 'description' | 'occasionTypeId' | 'eventDate'
>

export type UpdateListFields = Partial<
  Pick<
    typeof lists.$inferInsert,
    | 'title'
    | 'description'
    | 'occasionTypeId'
    | 'eventDate'
    | 'visibility'
    | 'personalNote'
    | 'isInspiration'
  >
>

interface ListUpdateInputFields {
  title?: string | undefined
  description?: string | null | undefined
  occasionTypeId?: string | null | undefined
  eventDate?: string | null | undefined
  personalNote?: string | null | undefined
}

export function buildListUpdatePatch(input: ListUpdateInputFields): UpdateListFields {
  return pickDefined({
    title: input.title,
    description: input.description,
    occasionTypeId: input.occasionTypeId,
    eventDate: input.eventDate,
    personalNote: input.personalNote,
  })
}

type DbOrTx = typeof db | Parameters<Parameters<typeof db.transaction>[0]>[0]

export function findListById(id: string): Promise<List | undefined> {
  return db.query.lists.findFirst({ where: eq(lists.id, id) })
}

export async function insertList(data: InsertList, tx?: DbOrTx): Promise<List | undefined> {
  const executor = tx ?? db
  const [row] = await executor.insert(lists).values(data).returning()
  return row
}

type DbClient = typeof db | DbTransaction

export async function updateList(
  id: string,
  fields: UpdateListFields,
  client: DbClient = db,
): Promise<List | undefined> {
  const [row] = await client.update(lists).set(fields).where(eq(lists.id, id)).returning()
  return row
}

export async function deleteList(id: string): Promise<List | undefined> {
  const [row] = await db.delete(lists).where(eq(lists.id, id)).returning()
  return row
}

// Serialises writes scoped to a list (e.g. its single active invitation) until the transaction
// ends. NO KEY UPDATE: the FK checks of rows inserted under the list (KEY SHARE) are not blocked.
export async function lockList(id: string, tx: DbTransaction): Promise<void> {
  await tx.select({ id: lists.id }).from(lists).where(eq(lists.id, id)).for('no key update')
}

// An inspiration list must be owned by a creator: an account leaving the role unpublishes its lists.
export async function unpublishListsOwnedBy(userId: string, tx: DbTransaction): Promise<void> {
  await tx
    .update(lists)
    .set({ isInspiration: false })
    .where(and(eq(lists.isInspiration, true), inArray(lists.id, selectListIdsOwnedBy(userId))))
}

export async function publishPublicListsOwnedBy(
  userId: string,
  tx: DbTransaction,
): Promise<number> {
  const rows = await tx
    .update(lists)
    .set({ isInspiration: true })
    .where(
      and(
        eq(lists.visibility, ListVisibilities.PUBLIC),
        inArray(lists.id, selectListIdsOwnedBy(userId)),
      ),
    )
    .returning({ id: lists.id })
  return rows.length
}
