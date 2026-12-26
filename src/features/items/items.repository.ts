import { and, asc, count, desc, eq, gte, ilike, inArray, lte, or, sql } from 'drizzle-orm'
import type { SQL } from 'drizzle-orm'
import { alias, QueryBuilder } from 'drizzle-orm/pg-core'
import { CONTRIBUTOR_ROLE_VALUES } from '@keimelion/sdk/enums'
import type { ItemsListQueryParsed, TagSummaryParsed } from '@keimelion/sdk/schemas'
import { db } from '../../db/client.js'
import { categories } from '../../db/entities/categories/categories.schema.js'
import { currencies } from '../../db/entities/currencies/currencies.schema.js'
import { itemCategories } from '../../db/entities/item-categories/item-categories.schema.js'
import { itemSources } from '../../db/entities/item-sources/item-sources.schema.js'
import { itemTags } from '../../db/entities/item-tags/item-tags.schema.js'
import { listItems } from '../../db/entities/list-items/list-items.schema.js'
import { listUsers } from '../../db/entities/list-users/list-users.schema.js'
import { items } from '../../db/entities/items/items.schema.js'
import { ITEM_WITH_SOURCES_WITH } from '../../db/entities/items/items.repository.js'
import {
  trendingScoreExtras,
  trendingScoreOf,
} from '../../db/entities/item-trending-scores/item-trending-scores.repository.js'
import { shops } from '../../db/entities/shops/shops.schema.js'
import { tags } from '../../db/entities/tags/tags.schema.js'
import { escapeIlikePattern } from '../../shared/db/filter-where.js'
import { unaccent } from '../../shared/db/unaccent.js'
import type { ItemRowWithSources } from '../../shared/types/item.js'
import { getOffset } from '../../shared/utils/pagination.js'

const subqueryBuilder = new QueryBuilder()
const categoryTree = sql.identifier('category_tree')
const CHILD_CATEGORIES_ALIAS = 'child_categories'
const childCategories = alias(categories, CHILD_CATEGORIES_ALIAS)
const sourceCurrencies = alias(currencies, 'source_currencies')
const budgetCurrencies = alias(currencies, 'budget_currencies')

export interface CatalogItemRow extends ItemRowWithSources {
  trendingScore: number
}

export function findCatalogItems(query: ItemsListQueryParsed): Promise<CatalogItemRow[]> {
  return db.query.items.findMany({
    where: buildCatalogWhere(query),
    orderBy: (item) => buildCatalogOrder(item, query.sort),
    limit: query.limit,
    offset: getOffset(query),
    with: ITEM_WITH_SOURCES_WITH,
    extras: trendingScoreExtras,
  })
}

export function findCatalogItemById(id: string): Promise<CatalogItemRow | undefined> {
  return db.query.items.findFirst({
    where: eq(items.id, id),
    with: ITEM_WITH_SOURCES_WITH,
    extras: trendingScoreExtras,
  })
}

export async function countCatalogItems(query: ItemsListQueryParsed): Promise<number> {
  const [row] = await db.select({ total: count() }).from(items).where(buildCatalogWhere(query))
  return row?.total ?? 0
}

export function findCatalogTags(limit: number): Promise<TagSummaryParsed[]> {
  const usage = count(itemTags.itemId)
  return db
    .select({ id: tags.id, name: tags.name, slug: tags.slug })
    .from(tags)
    .innerJoin(itemTags, eq(itemTags.tagId, tags.id))
    .groupBy(tags.id)
    .orderBy(desc(usage), asc(tags.name))
    .limit(limit)
}

export interface ItemListMembership {
  itemId: string
  listId: string
}

export function findListsHoldingItems(
  userId: string,
  itemIds: string[],
): Promise<ItemListMembership[]> {
  return db
    .select({ itemId: listItems.itemId, listId: listItems.listId })
    .from(listItems)
    .innerJoin(
      listUsers,
      and(
        eq(listUsers.listId, listItems.listId),
        eq(listUsers.userId, userId),
        inArray(listUsers.role, [...CONTRIBUTOR_ROLE_VALUES]),
      ),
    )
    .where(inArray(listItems.itemId, itemIds))
}

// Ties on the score (every item without recent activity scores 0) fall back to the newest first,
// then to the id, so that pages never overlap.
function buildCatalogOrder(
  item: typeof items._.columns,
  sort: ItemsListQueryParsed['sort'],
): SQL[] {
  if (sort === undefined) return [desc(item.createdAt)]

  const byScore = sort.direction === 'asc' ? asc : desc
  return [byScore(trendingScoreOf(item.id)), desc(item.createdAt), asc(item.id)]
}

function buildCatalogWhere({
  query,
  category,
  tag,
  shop,
  ...budget
}: ItemsListQueryParsed): SQL | undefined {
  return and(
    query === undefined ? undefined : matchesSearchQuery(query),
    category === undefined ? undefined : isInCategoryTree(category),
    tag === undefined ? undefined : hasTag(tag),
    shop === undefined ? undefined : isSoldBy(shop),
    isWithinBudget(budget),
  )
}

function hasTag(tag: string): SQL {
  const itemIdsWithTag = subqueryBuilder
    .select({ itemId: itemTags.itemId })
    .from(itemTags)
    .innerJoin(tags, eq(tags.id, itemTags.tagId))
    .where(or(eq(sql`${tags.id}::text`, tag), eq(tags.slug, tag)))
  return inArray(items.id, itemIdsWithTag)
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

function isSoldBy(shopDomain: string): SQL {
  const itemIdsSoldByShop = subqueryBuilder
    .select({ itemId: itemSources.itemId })
    .from(itemSources)
    .innerJoin(shops, eq(shops.id, itemSources.shopId))
    .where(eq(shops.domain, shopDomain))
  return inArray(items.id, itemIdsSoldByShop)
}

// Prices are converted through the USD pivot (`usd_rate` = units of the currency per 1 USD) and
// compared to the cent, as displayed. An item without a priced source has no minimum: it never matches.
function isWithinBudget({
  minPrice,
  maxPrice,
  currency,
}: Pick<ItemsListQueryParsed, 'minPrice' | 'maxPrice' | 'currency'>): SQL | undefined {
  if (minPrice === undefined && maxPrice === undefined) return undefined

  const cheapestPrice = sql`round(min(${itemSources.price} * ${budgetCurrencies.usdRate} / ${sourceCurrencies.usdRate}), 2)`
  const itemIdsWithinBudget = subqueryBuilder
    .select({ itemId: itemSources.itemId })
    .from(itemSources)
    .innerJoin(sourceCurrencies, eq(sourceCurrencies.code, itemSources.currency))
    .innerJoin(budgetCurrencies, eq(budgetCurrencies.code, currency))
    .groupBy(itemSources.itemId)
    .having(
      and(
        minPrice === undefined ? undefined : gte(cheapestPrice, sql`${minPrice}::numeric`),
        maxPrice === undefined ? undefined : lte(cheapestPrice, sql`${maxPrice}::numeric`),
      ),
    )
  return inArray(items.id, itemIdsWithinBudget)
}
