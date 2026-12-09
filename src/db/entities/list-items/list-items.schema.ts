import { check, index, pgTable, text, unique, uuid } from 'drizzle-orm/pg-core'
import { sql } from 'drizzle-orm'
import { timestamps, uuidPrimaryKey } from '../../../shared/db/columns.js'
import {
  httpsUrlCheck,
  nonEmptyCheck,
  nonEmptyVarchar,
  nonNegativeCheck,
  nonNegativeInt,
  positiveSmallInt,
} from '../../../shared/db/checks.js'
import {
  MAX_CUSTOM_NAME_LENGTH,
  MAX_QUANTITY_DESIRED,
  MAX_SOURCE_URL_LENGTH,
} from '@keimelion/sdk/schemas'
import { lists } from '../lists/lists.schema.js'
import { items } from '../items/items.schema.js'
import { users } from '../users/users.schema.js'

export const listItems = pgTable(
  'list_items',
  {
    id: uuidPrimaryKey(),
    listId: uuid('list_id')
      .notNull()
      .references(() => lists.id, { onDelete: 'cascade' }),
    itemId: uuid('item_id')
      .notNull()
      .references(() => items.id, { onDelete: 'restrict' }),
    quantityDesired: positiveSmallInt('quantity_desired').notNull().default(1),
    sortOrder: nonNegativeInt('sort_order'),
    creatorNote: text('creator_note'),
    customName: nonEmptyVarchar('custom_name', MAX_CUSTOM_NAME_LENGTH),
    customUrl: nonEmptyVarchar('custom_url', MAX_SOURCE_URL_LENGTH),
    addedByUserId: uuid('added_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    ...timestamps(),
  },
  (table) => [
    unique('list_items_list_id_item_id_unique').on(table.listId, table.itemId),
    index('list_items_item_id_idx').on(table.itemId),
    index('list_items_added_by_user_id_idx').on(table.addedByUserId),
    check(
      'quantity_desired_range_check',
      sql`${table.quantityDesired} BETWEEN 1 AND ${sql.raw(String(MAX_QUANTITY_DESIRED))}`,
    ),
    nonNegativeCheck(table.sortOrder, { nullable: true }),
    nonEmptyCheck(table.customName),
    nonEmptyCheck(table.customUrl),
    httpsUrlCheck(table.customUrl),
  ],
)

export type ListItem = typeof listItems.$inferSelect
