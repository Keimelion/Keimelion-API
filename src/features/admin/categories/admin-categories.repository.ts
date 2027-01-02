import { and, asc, eq, inArray, isNull } from 'drizzle-orm'
import type { SQL } from 'drizzle-orm'
import type { DbTransaction } from '../../../db/client.js'
import { db } from '../../../db/client.js'
import { categories } from '../../../db/entities/categories/categories.schema.js'
import { buildPositionCase } from '../../../shared/db/position-case.js'
import type { CategoryRowWithTranslations } from '../../../shared/types/category.js'

export function findAllCategoriesForAdmin(): Promise<CategoryRowWithTranslations[]> {
  return db.query.categories.findMany({
    orderBy: [asc(categories.depth), asc(categories.slug)],
    with: { translations: true },
  })
}

export async function lockSiblingCategoryIds(
  parentId: string | null,
  tx: DbTransaction,
): Promise<string[]> {
  const rows = await tx
    .select({ id: categories.id })
    .from(categories)
    .where(siblingsWhere(parentId))
    .for('no key update')
  return rows.map((row) => row.id)
}

export async function updateCategorySortOrders(
  parentId: string | null,
  orderedIds: readonly string[],
  tx: DbTransaction,
): Promise<void> {
  await tx
    .update(categories)
    .set({ sortOrder: buildPositionCase(categories.id, orderedIds) })
    .where(and(siblingsWhere(parentId), inArray(categories.id, [...orderedIds])))
}

function siblingsWhere(parentId: string | null): SQL {
  if (parentId === null) return isNull(categories.parentId)
  return eq(categories.parentId, parentId)
}
