import { asc, eq, isNotNull } from 'drizzle-orm'
import { db } from '../../db/client.js'
import { itemSources } from '../../db/entities/item-sources/item-sources.schema.js'
import { listItems } from '../../db/entities/list-items/list-items.schema.js'
import type { Item } from '../../db/entities/items/items.schema.js'
import type { ItemSource } from '../../db/entities/item-sources/item-sources.schema.js'
import type { List } from '../../db/entities/lists/lists.schema.js'

export interface ReservationEmailListItemRow {
  customName: string | null
  customUrl: string | null
  item: Pick<Item, 'name'> & { sources: Pick<ItemSource, 'sourceUrl' | 'affiliateUrl'>[] }
  list: Pick<List, 'title' | 'slug'>
}

// The shop link of a gift: the list item's own customUrl, else its oldest source with a merchant URL
export function findListItemForReservationEmail(
  listItemId: string,
): Promise<ReservationEmailListItemRow | undefined> {
  return db.query.listItems.findFirst({
    where: eq(listItems.id, listItemId),
    columns: { customName: true, customUrl: true },
    with: {
      item: {
        columns: { name: true },
        with: {
          sources: {
            columns: { sourceUrl: true, affiliateUrl: true },
            where: isNotNull(itemSources.sourceUrl),
            orderBy: asc(itemSources.createdAt),
            limit: 1,
          },
        },
      },
      list: { columns: { title: true, slug: true } },
    },
  })
}
