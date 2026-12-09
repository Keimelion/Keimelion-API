import { char, check, numeric, pgTable, text, timestamp } from 'drizzle-orm/pg-core'
import { sql } from 'drizzle-orm'
import { timestamps } from '../../../shared/db/columns.js'
import { nonNegativeCheck, nonNegativeSmallInt } from '../../../shared/db/checks.js'

/**
 * Supported ISO 4217 currencies with their display metadata and current
 * USD-pivot rate. `usd_rate` is "units of this currency per 1 USD"
 * (e.g. EUR.usd_rate = 0.92 means 1 USD = 0.92 EUR).
 *
 * Rows are seeded by the migration and must stay in sync with
 * `SupportedCurrencies` in `@keimelion/sdk/enums`. A follow-up
 * ticket will refresh `usd_rate` + `usd_rate_as_of` daily from a provider.
 */
export const currencies = pgTable(
  'currencies',
  {
    code: char('code', { length: 3 }).primaryKey(),
    name: text('name').notNull(),
    symbol: text('symbol').notNull(),
    decimals: nonNegativeSmallInt('decimals').notNull().default(2),
    usdRate: numeric('usd_rate', { precision: 18, scale: 8 }).notNull(),
    usdRateAsOf: timestamp('usd_rate_as_of', { withTimezone: true })
      .notNull()
      .default(sql`now()`),
    ...timestamps(),
  },
  (table) => [
    nonNegativeCheck(table.decimals),
    check('usd_rate_positive_check', sql`${table.usdRate} > 0`),
  ],
)

export type Currency = typeof currencies.$inferSelect
