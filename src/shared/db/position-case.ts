import { type SQL, sql } from 'drizzle-orm'
import type { AnyPgColumn } from 'drizzle-orm/pg-core'

export function buildPositionCase(idColumn: AnyPgColumn, orderedIds: readonly string[]): SQL {
  const positionCases = sql.join(
    orderedIds.map((id, position) => sql`WHEN ${id}::uuid THEN ${position}::integer`),
    sql` `,
  )
  return sql`CASE ${idColumn} ${positionCases} END`
}
