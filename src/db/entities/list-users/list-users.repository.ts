import { and, eq, inArray } from 'drizzle-orm'
import type { SQLWrapper } from 'drizzle-orm'
import { db } from '../../client.js'
import { ListUserRoles } from '@keimelion/sdk/enums'
import type { ListUserRole } from '@keimelion/sdk/enums'
import { lists } from '../lists/lists.schema.js'
import { listUsers } from './list-users.schema.js'
import type { ListUser } from './list-users.schema.js'
import { selectActiveAccountIds } from '../users/users.repository.js'

type DbOrTx = typeof db | Parameters<Parameters<typeof db.transaction>[0]>[0]

export function findActiveEditorForList(listId: string): Promise<ListUser | undefined> {
  return db.query.listUsers.findFirst({
    where: and(eq(listUsers.listId, listId), eq(listUsers.role, ListUserRoles.EDITOR)),
  })
}

export async function insertListUser(
  listId: string,
  userId: string,
  role: ListUserRole,
  tx?: DbOrTx,
): Promise<ListUser | undefined> {
  const executor = tx ?? db
  const [row] = await executor.insert(listUsers).values({ listId, userId, role }).returning()
  return row
}

// A viewer who accepts an invitation becomes an editor. The join date starts over, so the members
// never learn that the list was viewed before. Resolves to undefined for an owner or an editor.
export async function upsertListEditor(
  listId: string,
  userId: string,
  tx: DbOrTx,
): Promise<ListUser | undefined> {
  const now = new Date()
  const [row] = await tx
    .insert(listUsers)
    .values({ listId, userId, role: ListUserRoles.EDITOR })
    .onConflictDoUpdate({
      target: [listUsers.listId, listUsers.userId],
      set: { role: ListUserRoles.EDITOR, createdAt: now, updatedAt: now },
      setWhere: eq(listUsers.role, ListUserRoles.VIEWER),
    })
    .returning()
  return row
}

// Viewing again only moves updatedAt (the last opening); an owner or editor row is never touched.
export async function upsertListViewer(listId: string, userId: string): Promise<void> {
  await db
    .insert(listUsers)
    .values({ listId, userId, role: ListUserRoles.VIEWER })
    .onConflictDoUpdate({
      target: [listUsers.listId, listUsers.userId],
      set: { updatedAt: new Date() },
      setWhere: eq(listUsers.role, ListUserRoles.VIEWER),
    })
}

export async function deleteListViewer(listSlug: string, userId: string): Promise<void> {
  const listIds = db.select({ id: lists.id }).from(lists).where(eq(lists.slug, listSlug))
  await db
    .delete(listUsers)
    .where(
      and(
        eq(listUsers.userId, userId),
        eq(listUsers.role, ListUserRoles.VIEWER),
        inArray(listUsers.listId, listIds),
      ),
    )
}

export async function deleteListEditor(
  listId: string,
  userId: string,
  tx?: DbOrTx,
): Promise<ListUser | undefined> {
  const executor = tx ?? db
  const [row] = await executor
    .delete(listUsers)
    .where(
      and(
        eq(listUsers.listId, listId),
        eq(listUsers.userId, userId),
        eq(listUsers.role, ListUserRoles.EDITOR),
      ),
    )
    .returning()
  return row
}

export function selectListIdsOwnedBy(userId: string): SQLWrapper {
  return db
    .select({ listId: listUsers.listId })
    .from(listUsers)
    .where(and(eq(listUsers.userId, userId), eq(listUsers.role, ListUserRoles.OWNER)))
}

export function selectListIdsWithActiveOwner(): SQLWrapper {
  return db
    .select({ listId: listUsers.listId })
    .from(listUsers)
    .where(
      and(
        eq(listUsers.role, ListUserRoles.OWNER),
        inArray(listUsers.userId, selectActiveAccountIds()),
      ),
    )
}
