import { and, count, desc, eq, ilike, inArray, sql } from 'drizzle-orm'
import type { SQL } from 'drizzle-orm'
import { alias, QueryBuilder } from 'drizzle-orm/pg-core'
import type { ItemsListQueryParsed } from '@keimelion/sdk/schemas'
import { db } from '../../db/client.js'
import { categories } from '../../db/entities/categories/categories.schema.js'
import { itemCategories } from '../../db/entities/item-categories/item-categories.schema.js'
import { itemSources } from '../../db/entities/item-sources/item-sources.schema.js'
import { itemTags } from '../../db/entities/item-tags/item-tags.schema.js'
import { items } from '../../db/entities/items/items.schema.js'
import { ITEM_WITH_SOURCES_WITH } from '../../db/entities/items/items.repository.js'
import { shops } from '../../db/entities/shops/shops.schema.js'
import { tags } from '../../db/entities/tags/tags.schema.js'
import { escapeIlikePattern } from '../../shared/db/filter-where.js'
import { unaccent } from '../../shared/db/unaccent.js'
import type { ItemRowWithSources } from '../../shared/types/item.js'
import { getOffset } from '../../shared/utils/pagination.js'

export { findItemByIdWithSources } from '../../db/entities/items/items.repository.js'

const subqueryBuilder = new QueryBuilder()
const categoryTree = sql.identifier('category_tree')
const CHILD_CATEGORIES_ALIAS = 'child_categories'
const childCategories = alias(categories, CHILD_CATEGORIES_ALIAS)

export function findCatalogItems(query: ItemsListQueryParsed): Promise<ItemRowWithSources[]> {
  return db.query.items.findMany({
    where: buildCatalogWhere(query),
    orderBy: [desc(items.createdAt)],
    limit: query.limit,
    offset: getOffset(query),
    with: ITEM_WITH_SOURCES_WITH,
  })
}

export async function countCatalogItems(query: ItemsListQueryParsed): Promise<number> {
  const [row] = await db.select({ total: count() }).from(items).where(buildCatalogWhere(query))
  return row?.total ?? 0
}

function buildCatalogWhere({ query, category }: ItemsListQueryParsed): SQL | undefined {
  return and(
    query === undefined ? undefined : matchesSearchQuery(query),
    category === undefined ? undefined : isInCategoryTree(category),
  )
}

// One indexable branch per searched column (trigram GIN on immutable_unaccent), merged by UNION:
// an OR across the item columns and the tag / shop subqueries would force a sequential scan.
function matchesSearchQuery(searchQuery: string): SQL {
  const pattern = unaccent(`%${escapeIlikePattern(searchQuery)}%`)
  const matchingItemIds = subqueryBuilder
    .select({ itemId: items.id })
    .from(items)
    .where(ilike(unaccent(items.name), pattern))
    .union(
      subqueryBuilder
        .select({ itemId: items.id })
        .from(items)
        .where(ilike(unaccent(items.description), pattern)),
    )
    .union(
      subqueryBuilder
        .select({ itemId: itemTags.itemId })
        .from(itemTags)
        .innerJoin(tags, eq(tags.id, itemTags.tagId))
        .where(ilike(unaccent(tags.name), pattern)),
    )
    .union(
      subqueryBuilder
        .select({ itemId: itemSources.itemId })
        .from(itemSources)
        .innerJoin(shops, eq(shops.id, itemSources.shopId))
        .where(ilike(unaccent(shops.name), pattern)),
    )
  return inArray(items.id, matchingItemIds)
}

// The subqueries stay query builders: db.query rewrites every column of a raw `where` SQL onto
// the root "items" alias, but leaves nested selects untouched.
function isInCategoryTree(category: string): SQL {
  const itemIdsInCategoryTree = subqueryBuilder
    .select({ itemId: itemCategories.itemId })
    .from(itemCategories)
    .where(inArray(itemCategories.categoryId, selectCategoryTreeIds(category)))
  return inArray(items.id, itemIdsInCategoryTree)
}

function selectCategoryTreeIds(category: string): SQL {
  return sql`(
    with recursive ${categoryTree} (id) as (
      select ${categories.id} from ${categories}
      where ${categories.id}::text = ${category} or ${categories.slug} = ${category}
      union
      select ${childCategories.id} from ${categories} as ${sql.identifier(CHILD_CATEGORIES_ALIAS)}
      inner join ${categoryTree} on ${childCategories.parentId} = ${categoryTree}.id
    )
    select id from ${categoryTree}
  )`
}
