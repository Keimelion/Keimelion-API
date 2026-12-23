import { sql } from 'drizzle-orm'
import { boolean, check, date, index, pgEnum, pgTable, text, uuid } from 'drizzle-orm/pg-core'
import type { AnyPgColumn } from 'drizzle-orm/pg-core'
import { timestamps, uuidPrimaryKey } from '../../../shared/db/columns.js'
import { localeEnum } from '../../../shared/db/translations.js'
import {
  dateRangeCheck,
  nonEmptyCheck,
  nonEmptyVarchar,
  slugCheck,
  slugVarchar,
} from '../../../shared/db/checks.js'
import { LIST_VISIBILITY_VALUES, ListVisibilities } from '@keimelion/sdk/enums'
import { MAX_LIST_EVENT_DATE, MIN_LIST_EVENT_DATE } from '@keimelion/sdk/schemas'
import { images } from '../images/images.schema.js'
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
    // The language the list is written in. Copied from the owner's locale when an admin publishes
    // the list, then independent of it.
    language: localeEnum('language'),
    coverImageId: uuid('cover_image_id').references((): AnyPgColumn => images.id, {
      onDelete: 'set null',
    }),
    ...timestamps(),
  },
  (table) => [
    index('lists_occasion_type_id_idx').on(table.occasionTypeId),
    index('lists_cover_image_id_idx').on(table.coverImageId),
    nonEmptyCheck(table.title),
    slugCheck(table.slug),
    dateRangeCheck(table.eventDate, { min: MIN_LIST_EVENT_DATE, max: MAX_LIST_EVENT_DATE }),
    check(
      'lists_inspiration_language_check',
      sql`${table.isInspiration} = false OR ${table.language} IS NOT NULL`,
    ),
  ],
)

export type List = typeof lists.$inferSelect
