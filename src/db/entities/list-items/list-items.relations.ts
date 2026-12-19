import { relations } from 'drizzle-orm'
import { listItems } from './list-items.schema.js'
import { items } from '../items/items.schema.js'
import { lists } from '../lists/lists.schema.js'
import { reservations } from '../reservations/reservations.schema.js'
import { users } from '../users/users.schema.js'

export const listItemsRelations = relations(listItems, ({ one, many }) => ({
  list: one(lists, {
    fields: [listItems.listId],
    references: [lists.id],
  }),
  item: one(items, {
    fields: [listItems.itemId],
    references: [items.id],
  }),
  addedByUser: one(users, {
    fields: [listItems.addedByUserId],
    references: [users.id],
  }),
  reservations: many(reservations),
}))
