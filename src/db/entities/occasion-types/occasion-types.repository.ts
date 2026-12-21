import type { DbTransaction } from '../../client.js'
import { and, asc, count, eq, sql } from 'drizzle-orm'
import { db } from '../../client.js'
import { occasionTypes, occasionTypeTranslations } from './occasion-types.schema.js'
import { getOffset } from '../../../shared/utils/pagination.js'
import { DEFAULT_LOCALE } from '@keimelion/sdk/enums'
import type { Locale } from '@keimelion/sdk/enums'
import type { PaginationQueryParsed } from '@keimelion/sdk/schemas'
import type { OccasionType, OccasionTypeTranslation } from './occasion-types.schema.js'
import type { OccasionTypeRowWithTranslations } from '../../../shared/types/occasion-type.js'

type InsertOccasionTypeFields = Omit<
  typeof occasionTypes.$inferInsert,
  'id' | 'createdAt' | 'updatedAt'
>

interface InsertTranslationFields {
  locale: OccasionTypeTranslation['locale']
  label: string
}

type UpdateOccasionTypeFields = Partial<
  Pick<typeof occasionTypes.$inferInsert, 'emoji' | 'sortOrder' | 'isActive'>
>

export interface OccasionTypeWithLabel {
  id: string
  slug: string
  label: string
  emoji: string | null
  sortOrder: number
  isActive: boolean
}

export function listActiveOccasionTypes(locale: Locale): Promise<OccasionTypeWithLabel[]> {
  return db
    .select({
      id: occasionTypes.id,
      slug: occasionTypes.slug,
      label: sql<string>`COALESCE(t.label, t_fallback.label)`,
      emoji: occasionTypes.emoji,
      sortOrder: occasionTypes.sortOrder,
      isActive: occasionTypes.isActive,
    })
    .from(occasionTypes)
    .leftJoin(
      sql`${occasionTypeTranslations} AS t`,
      and(eq(sql`t.occasion_type_id`, occasionTypes.id), eq(sql`t.locale`, locale)),
    )
    .leftJoin(
      sql`${occasionTypeTranslations} AS t_fallback`,
      and(
        eq(sql`t_fallback.occasion_type_id`, occasionTypes.id),
        eq(sql`t_fallback.locale`, DEFAULT_LOCALE),
      ),
    )
    .where(eq(occasionTypes.isActive, true))
    .orderBy(asc(occasionTypes.sortOrder))
}

const OCCASION_TYPE_WITH_TRANSLATIONS = { translations: true } as const

export async function findOccasionTypeById(id: string): Promise<OccasionType | undefined> {
  return db.query.occasionTypes.findFirst({ where: eq(occasionTypes.id, id) })
}

export function findOccasionTypeByIdWithTranslations(
  id: string,
): Promise<OccasionTypeRowWithTranslations | undefined> {
  return db.query.occasionTypes.findFirst({
    where: eq(occasionTypes.id, id),
    with: OCCASION_TYPE_WITH_TRANSLATIONS,
  })
}

export function findAllOccasionTypesWithTranslations(
  input: PaginationQueryParsed,
): Promise<OccasionTypeRowWithTranslations[]> {
  const offset = getOffset(input)
  return db.query.occasionTypes.findMany({
    orderBy: asc(occasionTypes.sortOrder),
    limit: input.limit,
    offset,
    with: OCCASION_TYPE_WITH_TRANSLATIONS,
  })
}

export function findActiveOccasionTypesWithTranslations(): Promise<
  OccasionTypeRowWithTranslations[]
> {
  return db.query.occasionTypes.findMany({
    where: eq(occasionTypes.isActive, true),
    orderBy: asc(occasionTypes.sortOrder),
    with: OCCASION_TYPE_WITH_TRANSLATIONS,
  })
}

export async function countOccasionTypes(): Promise<number> {
  const [row] = await db.select({ count: count() }).from(occasionTypes)
  return row?.count ?? 0
}

export async function insertOccasionType(
  fields: InsertOccasionTypeFields,
  translations: InsertTranslationFields[],
): Promise<OccasionType | undefined> {
  return db.transaction(async (tx) => {
    const [row] = await tx.insert(occasionTypes).values(fields).returning()
    if (!row) return undefined
    await tx
      .insert(occasionTypeTranslations)
      .values(translations.map((translation) => ({ occasionTypeId: row.id, ...translation })))
    return row
  })
}

export async function updateOccasionType(
  id: string,
  fields: UpdateOccasionTypeFields,
  tx?: DbTransaction,
): Promise<OccasionType | undefined> {
  const [row] = await (tx ?? db)
    .update(occasionTypes)
    .set(fields)
    .where(eq(occasionTypes.id, id))
    .returning()
  return row
}

export async function upsertOccasionTypeTranslation(
  occasionTypeId: string,
  locale: OccasionTypeTranslation['locale'],
  label: string,
  tx?: DbTransaction,
): Promise<void> {
  await (tx ?? db)
    .insert(occasionTypeTranslations)
    .values({ occasionTypeId, locale, label })
    .onConflictDoUpdate({
      target: [occasionTypeTranslations.occasionTypeId, occasionTypeTranslations.locale],
      set: { label },
    })
}

export async function deleteOccasionTypeTranslation(
  occasionTypeId: string,
  locale: OccasionTypeTranslation['locale'],
  tx?: DbTransaction,
): Promise<void> {
  await (tx ?? db)
    .delete(occasionTypeTranslations)
    .where(
      and(
        eq(occasionTypeTranslations.occasionTypeId, occasionTypeId),
        eq(occasionTypeTranslations.locale, locale),
      ),
    )
}

export async function deleteOccasionType(id: string): Promise<OccasionType | undefined> {
  const [row] = await db.delete(occasionTypes).where(eq(occasionTypes.id, id)).returning()
  return row
}
