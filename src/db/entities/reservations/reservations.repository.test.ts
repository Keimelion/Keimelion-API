import { describe, it, expect, vi, beforeEach } from 'vitest'
import { PgDialect, QueryBuilder } from 'drizzle-orm/pg-core'
import type { SQL } from 'drizzle-orm'
import { db } from '../../client.js'
import {
  ANONYMIZED_RESERVER_NAME,
  anonymizeGuestReservationsBefore,
  findNamedReservationDuplicate,
} from './reservations.repository.js'

const CUTOFF = new Date('2026-06-02T10:00:00.000Z')
const GUEST_ONLY = '"reservations"."user_id" is null'
const CREATED_BEFORE_CUTOFF = '"reservations"."created_at" < $1'
const LIST_EVENT_BEFORE_CUTOFF =
  'exists (select "list_items"."id" from "list_items" inner join "lists" on "lists"."id" = "list_items"."list_id" ' +
  'where ("list_items"."id" = "reservations"."list_item_id" ' +
  'and ("lists"."event_date" is null or "lists"."event_date" < $2)))'
const IDENTITY_LEFT =
  '("reservations"."reserver_name" <> $3 or "reservations"."reserver_email" is not null ' +
  'or "reservations"."anonymous_token_hash" is not null or "reservations"."reserver_locale" is not null)'

interface UpdateSpies {
  setSpy: ReturnType<typeof vi.fn>
  whereSpy: ReturnType<typeof vi.fn>
}

function mockAnonymizeUpdate(updatedIds: string[]): UpdateSpies {
  const whereSpy = vi.fn().mockReturnValueOnce({
    returning: vi.fn().mockResolvedValueOnce(updatedIds.map((id) => ({ id }))),
  })
  const setSpy = vi.fn().mockReturnValueOnce({ where: whereSpy })
  vi.mocked(db.update).mockReturnValueOnce({ set: setSpy } as never)
  return { setSpy, whereSpy }
}

function renderedWhere(whereSpy: ReturnType<typeof vi.fn>): { sql: string; params: unknown[] } {
  return new PgDialect().sqlToQuery(whereSpy.mock.calls[0]?.[0] as SQL)
}

describe('anonymizeGuestReservationsBefore', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    const queryBuilder = new QueryBuilder()
    vi.mocked(db.select).mockImplementation(((fields: never) =>
      queryBuilder.select(fields)) as never)
  })

  it('replaces the name by the placeholder, clears email, token and locale, and keeps the quantity', async () => {
    const { setSpy } = mockAnonymizeUpdate(['reservation-1', 'reservation-2'])

    const anonymizedCount = await anonymizeGuestReservationsBefore(CUTOFF)

    expect(anonymizedCount).toBe(2)
    expect(setSpy).toHaveBeenCalledExactlyOnceWith({
      reserverName: ANONYMIZED_RESERVER_NAME,
      reserverEmail: null,
      anonymousTokenHash: null,
      reserverLocale: null,
    })
  })

  it('only targets reservations without an account', async () => {
    const { whereSpy } = mockAnonymizeUpdate([])

    await anonymizeGuestReservationsBefore(CUTOFF)

    expect(renderedWhere(whereSpy).sql).toContain(GUEST_ONLY)
  })

  it('requires both the reservation and the list event date to be past the cutoff', async () => {
    const { whereSpy } = mockAnonymizeUpdate([])

    await anonymizeGuestReservationsBefore(CUTOFF)

    const where = renderedWhere(whereSpy)
    expect(where.sql).toBe(
      `(${GUEST_ONLY} and ${CREATED_BEFORE_CUTOFF} and ${LIST_EVENT_BEFORE_CUTOFF} and ${IDENTITY_LEFT})`,
    )
    expect(where.params).toEqual([CUTOFF.toISOString(), '2026-06-02', ANONYMIZED_RESERVER_NAME])
  })

  it('skips reservations already anonymized so a rerun is a no-op', async () => {
    const { whereSpy } = mockAnonymizeUpdate([])

    const anonymizedCount = await anonymizeGuestReservationsBefore(CUTOFF)

    expect(anonymizedCount).toBe(0)
    expect(renderedWhere(whereSpy).sql).toContain(IDENTITY_LEFT)
  })
})

describe('findNamedReservationDuplicate', () => {
  it('ignores anonymized rows when matching on the name', async () => {
    const findFirst = vi.fn().mockResolvedValueOnce(undefined)
    const tx = { query: { reservations: { findFirst } } } as never

    await findNamedReservationDuplicate(
      { listItemId: 'item-1', reserverName: ANONYMIZED_RESERVER_NAME, reserverEmail: null },
      tx,
    )

    const { where } = findFirst.mock.calls[0]?.[0] as { where: SQL }
    const rendered = new PgDialect().sqlToQuery(where)
    expect(rendered.sql).toContain('"reservations"."reserver_name" <> $')
    expect(rendered.params).toContain(ANONYMIZED_RESERVER_NAME)
  })
})
