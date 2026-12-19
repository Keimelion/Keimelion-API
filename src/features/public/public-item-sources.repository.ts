import { and, eq, exists, inArray } from 'drizzle-orm'
import type { SQL } from 'drizzle-orm'
import { db } from '../../db/client.js'
import type { itemSources } from '../../db/entities/item-sources/item-sources.schema.js'
import { listItems } from '../../db/entities/list-items/list-items.schema.js'
import { selectListIdsWithActiveOwner } from '../../db/entities/list-users/list-users.repository.js'
import type { ItemSourceWithShop } from '../../shared/types/item.js'

// A source is reachable publicly only while its item sits on at least one list whose owner's
// account is active (shadow ban).
export function findItemSourceOnLiveListWithShop(
  id: string,
): Promise<ItemSourceWithShop | undefined> {
  return db.query.itemSources.findFirst({
    // The callback table is the query's alias: the correlated subquery must reference it, not the raw table.
    where: (source) => and(eq(source.id, id), isOnLiveList(source.itemId)),
    with: { shop: true },
  })
}

function isOnLiveList(itemId: typeof itemSources.itemId): SQL {
  return exists(
    db
      .select({ id: listItems.id })
      .from(listItems)
      .where(
        and(
          eq(listItems.itemId, itemId),
          inArray(listItems.listId, selectListIdsWithActiveOwner()),
        ),
      ),
  )
}
