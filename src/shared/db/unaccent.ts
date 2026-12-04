import { sql } from 'drizzle-orm'
import type { SQL, SQLWrapper } from 'drizzle-orm'
import { index } from 'drizzle-orm/pg-core'
import type { AnyPgColumn, IndexBuilder } from 'drizzle-orm/pg-core'

// Postgres unaccent() is only STABLE, so it cannot back an index: immutable_unaccent() is the
// IMMUTABLE wrapper created by migration 0046_unaccent-trigram-extensions.
export function unaccent(value: SQLWrapper | string): SQL {
  return sql`immutable_unaccent(${value})`
}

export function unaccentTrigramIndex(name: string, column: AnyPgColumn): IndexBuilder {
  return index(name).using('gin', sql`${unaccent(column)} gin_trgm_ops`)
}
