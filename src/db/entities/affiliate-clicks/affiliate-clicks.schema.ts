import { boolean, index, pgTable, uuid } from 'drizzle-orm/pg-core'
import { timestamps, uuidPrimaryKey } from '../../../shared/db/columns.js'
import { itemSources } from '../item-sources/item-sources.schema.js'
import { shops } from '../shops/shops.schema.js'

// RGPD: a click row carries no IP, IP hash or user id, so it is not personal data and stays out of
// GET /users/me/export (anonymous analytics exception, see CLAUDE.md).
export const affiliateClicks = pgTable(
  'affiliate_clicks',
  {
    id: uuidPrimaryKey(),
    itemSourceId: uuid('item_source_id').references(() => itemSources.id, { onDelete: 'set null' }),
    shopId: uuid('shop_id').references(() => shops.id, { onDelete: 'set null' }),
    isAffiliated: boolean('is_affiliated').notNull(),
    ...timestamps(),
  },
  (table) => [
    index('affiliate_clicks_item_source_id_idx').on(table.itemSourceId),
    index('affiliate_clicks_shop_id_idx').on(table.shopId),
  ],
)
