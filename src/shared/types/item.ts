import type { Item } from '../../db/entities/items/items.schema.js'
import type { ItemSource } from '../../db/entities/item-sources/item-sources.schema.js'
import type { ItemCategory } from '../../db/entities/item-categories/item-categories.schema.js'
import type { ItemTag } from '../../db/entities/item-tags/item-tags.schema.js'
import type { ListItem } from '../../db/entities/list-items/list-items.schema.js'
import type { Image } from '../../db/entities/images/images.schema.js'
import type { Shop } from '../../db/entities/shops/shops.schema.js'
import type {
  Category,
  CategoryTranslation,
} from '../../db/entities/categories/categories.schema.js'
import type { Tag } from '../../db/entities/tags/tags.schema.js'
import { ItemStatuses } from '@keimelion/sdk/enums'
import type { ItemStatus, Locale } from '@keimelion/sdk/enums'
import { toShopPublic } from './shop.js'
import { resolveCategoryName, toCategoryPublic } from './category.js'
import type { CategoryPublic } from './category.js'
import { toTagPublic } from './tag.js'
import { toImageDetail } from '../../features/uploads/images.mapper.js'
import type {
  ItemDetailParsed,
  ItemSourceDetailParsed,
  ItemWithSourcesDetailParsed,
  ListItemDetailParsed,
} from '@keimelion/sdk/schemas'

export type ItemDetail = ItemDetailParsed

export type ItemWithSources = ItemWithSourcesDetailParsed

export interface ItemRowWithImage extends Item {
  image: Image | null
}

export type ItemSourceDetail = ItemSourceDetailParsed

export interface ItemSourceWithShop extends ItemSource {
  shop: Shop | null
}

export interface ItemSourceWithShopAndItem extends ItemSourceWithShop {
  item: ItemRowWithImage
}

export interface CategoryRowWithTranslationsForItem extends Category {
  translations: CategoryTranslation[]
}

export interface ItemCategoryWithCategoryRow extends ItemCategory {
  category: CategoryRowWithTranslationsForItem
}

export interface ItemTagWithTagRow extends ItemTag {
  tag: Tag
}

export interface ItemRowWithSources extends ItemRowWithImage {
  sources: ItemSourceWithShop[]
  itemCategories: ItemCategoryWithCategoryRow[]
  itemTags: ItemTagWithTagRow[]
}

export type ListItemDetail = ListItemDetailParsed

export interface ListItemRowWithReservedTotal extends ListItem {
  quantityReservedTotal: number
}

export interface ListItemWrite {
  quantityDesired: number
  creatorNote: string | null
  customName: string | null
  customUrl: string | null
  sortOrder: number | null
}

interface NamedListItemRow {
  customName: string | null
  item: Pick<Item, 'name'>
}

export function toItemDetail(item: ItemRowWithImage): ItemDetail {
  const { image } = item
  return {
    id: item.id,
    name: item.name,
    description: item.description ?? null,
    gtin: item.gtin ?? null,
    imageId: item.imageId ?? null,
    image: image ? toImageDetail(image) : null,
    createdByUserId: item.createdByUserId ?? null,
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
  }
}

export function toItemSourceDetail(source: ItemSourceWithShop): ItemSourceDetail {
  return {
    id: source.id,
    itemId: source.itemId,
    shopId: source.shopId ?? null,
    shop: source.shop ? toShopPublic(source.shop) : null,
    sourceUrl: source.sourceUrl ?? null,
    price: source.price ?? null,
    currency: source.currency,
    createdAt: source.createdAt,
    updatedAt: source.updatedAt,
  }
}

export function toItemSourceDetailWithoutShop(source: ItemSource): ItemSourceDetail {
  return toItemSourceDetail({ ...source, shop: null })
}

export function toItemWithSources(item: ItemRowWithSources, locale: Locale): ItemWithSources {
  return {
    ...toItemDetail(item),
    sources: item.sources.map((source) => toItemSourceDetail(source)),
    categories: toItemCategoriesPublic(item.itemCategories, locale),
    tags: item.itemTags.map((link) => toTagPublic(link.tag)),
  }
}

export function toItemCategoriesPublic(
  itemCategories: ItemCategoryWithCategoryRow[],
  locale: Locale,
): CategoryPublic[] {
  return itemCategories.map((link) =>
    toCategoryPublic({
      id: link.category.id,
      parentId: link.category.parentId,
      slug: link.category.slug,
      depth: link.category.depth,
      name: resolveCategoryName(link.category.translations, locale),
    }),
  )
}

export function resolveItemStatus(
  quantityReservedTotal: number,
  quantityDesired: number,
): ItemStatus {
  return quantityReservedTotal >= quantityDesired ? ItemStatuses.RESERVED : ItemStatuses.AVAILABLE
}

export function toListItemDetail(listItem: ListItemRowWithReservedTotal): ListItemDetail {
  return {
    id: listItem.id,
    listId: listItem.listId,
    itemId: listItem.itemId,
    quantityDesired: listItem.quantityDesired,
    quantityReservedTotal: listItem.quantityReservedTotal,
    itemStatus: resolveItemStatus(listItem.quantityReservedTotal, listItem.quantityDesired),
    sortOrder: listItem.sortOrder ?? null,
    creatorNote: listItem.creatorNote ?? null,
    customName: listItem.customName ?? null,
    customUrl: listItem.customUrl ?? null,
    createdAt: listItem.createdAt,
    updatedAt: listItem.updatedAt,
  }
}

export function resolveListItemName(listItem: NamedListItemRow): string {
  return listItem.customName ?? listItem.item.name
}
