import { describe, it, expect } from 'vitest'
import { drizzle } from 'drizzle-orm/postgres-js'
import * as schema from '../index.js'
import { itemCountExtras, reservedTotalExtras } from './list-items.repository.js'

const renderingDb = drizzle.mock({ schema })

const RESERVED_TOTAL_OF_ROOT =
  'coalesce((select sum("quantity_booked") from "reservations" ' +
  'where "reservations"."list_item_id" = "listItems"."id"), 0)::integer'

describe('reservedTotalExtras', () => {
  it('sums the reservations of the aliased list item, defaulting to 0', () => {
    const query = renderingDb.query.listItems.findMany({ extras: reservedTotalExtras }).toSQL()

    expect(query.sql).toContain(`${RESERVED_TOTAL_OF_ROOT} as "quantity_reserved_total"`)
  })

  it('correlates on the nested relation alias, not on the raw list_items table', () => {
    const query = renderingDb.query.lists
      .findFirst({ with: { listItems: { extras: reservedTotalExtras } } })
      .toSQL()

    expect(query.sql).toContain('where "reservations"."list_item_id" = "lists_listItems"."id"')
    expect(query.sql).not.toContain('"reservations"."list_item_id" = "list_items"."id"')
  })
})

describe('itemCountExtras', () => {
  it('counts the items of the aliased list', () => {
    const query = renderingDb.query.lists
      .findMany({ extras: itemCountExtras, with: { listUsers: true } })
      .toSQL()

    expect(query.sql).toContain('from "list_items" where "list_items"."list_id" = "lists"."id"')
  })
})
