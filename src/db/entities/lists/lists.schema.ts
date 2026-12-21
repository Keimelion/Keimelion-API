import { boolean, date, index, pgEnum, pgTable, text, uuid } from 'drizzle-orm/pg-core'
import { timestamps, uuidPrimaryKey } from '../../../shared/db/columns.js'
import {
  dateRangeCheck,
  nonEmptyCheck,
  nonEmptyVarchar,
  slugCheck,
  slugVarchar,
} from '../../../shared/db/checks.js'
import { LIST_VISIBILITY_VALUES, ListVisibilities } from '@keimelion/sdk/enums'
import { MAX_LIST_EVENT_DATE, MIN_LIST_EVENT_DATE } from '@keimelion/sdk/schemas'
import { occasionTypes } from '../occasion-types/occasion-types.schema.js'

export const listVisibilityEnum = pgEnum('list_visibility', LIST_VISIBILITY_VALUES)

export const lists = pgTable(
  'lists',
  {
    id: uuidPrimaryKey(),
    occasionTypeId: uuid('occasion_type_id').references(() => occasionTypes.id, {
      onDelete: 'set null',
    }),
    title: nonEmptyVarchar('title', 200).notNull(),
    slug: slugVarchar('slug', 80).notNull().unique(),
    description: text('description'),
    visibility: listVisibilityEnum('visibility').notNull().default(ListVisibilities.PRIVATE),
    eventDate: date('event_date', { mode: 'string' }),
    // Set by an admin on a creator list, reset when the owner leaves the creator role.
    // See isInspirationList
    isInspiration: boolean('is_inspiration').notNull().default(false),
    personalNote: text('personal_note'),
    ...timestamps(),
  },
  (table) => [
    index('lists_occasion_type_id_idx').on(table.occasionTypeId),
    nonEmptyCheck(table.title),
    slugCheck(table.slug),
    dateRangeCheck(table.eventDate, { min: MIN_LIST_EVENT_DATE, max: MAX_LIST_EVENT_DATE }),
  ],
)

export type List = typeof lists.$inferSelect
