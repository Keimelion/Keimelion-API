import type { SQL } from 'drizzle-orm'
import { PgDialect } from 'drizzle-orm/pg-core'

export function renderSql(expression: unknown): ReturnType<PgDialect['sqlToQuery']> {
  return new PgDialect().sqlToQuery(expression as SQL)
}
