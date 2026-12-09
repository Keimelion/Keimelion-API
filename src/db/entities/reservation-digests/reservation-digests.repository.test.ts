import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { SQL } from 'drizzle-orm'
import { PgDialect } from 'drizzle-orm/pg-core'
import { db } from '../../client.js'
import { reservationDigests } from './reservation-digests.schema.js'
import {
  claimReservationDigests,
  deleteReservationDigestsByUserId,
  findDueReservationDigests,
} from './reservation-digests.repository.js'

const PERIOD_START = new Date('2026-06-01T00:00:00.000Z')
const SENT_AT = new Date('2026-06-02T00:00:00.000Z')
const KEY = {
  listId: '00000000-0000-0000-0000-0000000000a1',
  userId: '00000000-0000-0000-0000-0000000000b1',
}

function mockSelectChain(): { where: ReturnType<typeof vi.fn>; groupBy: ReturnType<typeof vi.fn> } {
  const groupBy = vi.fn().mockResolvedValueOnce([])
  const chain = { from: vi.fn(), innerJoin: vi.fn(), leftJoin: vi.fn(), where: vi.fn(), groupBy }
  chain.from.mockReturnValue(chain)
  chain.innerJoin.mockReturnValue(chain)
  chain.leftJoin.mockReturnValue(chain)
  chain.where.mockReturnValue(chain)
  vi.mocked(db.select).mockReturnValueOnce(chain as never)
  return chain
}

describe('findDueReservationDigests', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('selects opted-in, verified, active owners and editors with reservations since their last digest', async () => {
    const chain = mockSelectChain()

    await findDueReservationDigests({ sentAt: SENT_AT, periodStart: PERIOD_START })

    const where = new PgDialect().sqlToQuery(chain.where.mock.calls[0]?.[0] as SQL)
    expect(where.sql).toContain('"list_users"."role" in ($1, $2)')
    expect(where.sql).toContain('"users"."is_gift_reserved_email_opted_in" = $3')
    expect(where.sql).toContain('"users"."deleted_at" is null')
    expect(where.sql).toContain('"users"."banned_at" is null')
    expect(where.sql).toContain('"users"."email_verified_at" is not null')
    expect(where.sql).toContain('"lists"."deleted_at" is null')
    expect(where.sql).toContain('"reservation_digests"."last_sent_at" <= $4')
    expect(where.sql).toContain(
      '"reservations"."created_at" > COALESCE("reservation_digests"."last_sent_at", $5::timestamptz)',
    )
    expect(where.sql).toContain('"reservations"."created_at" <= $6')
    expect(where.sql).toContain('"reservations"."user_id" <> "users"."id"')
    expect(where.sql).toContain(
      '("reservations"."user_id" is not null or "reservations"."anonymous_token_hash" is not null or "list_users"."role" <> $7)',
    )
    expect(where.params).toEqual([
      'owner',
      'editor',
      true,
      PERIOD_START.toISOString(),
      PERIOD_START.toISOString(),
      SENT_AT.toISOString(),
      'owner',
    ])
    expect(chain.groupBy).toHaveBeenCalledOnce()
  })
})

describe('claimReservationDigests', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('does not touch the database when nothing is due', async () => {
    await expect(
      claimReservationDigests([], { sentAt: SENT_AT, periodStart: PERIOD_START }),
    ).resolves.toEqual([])

    expect(vi.mocked(db.insert)).not.toHaveBeenCalled()
  })

  it('upserts the send date only where the last digest is older than the period, and returns the claimed keys', async () => {
    const returning = vi.fn().mockResolvedValueOnce([KEY])
    const onConflictDoUpdate = vi.fn().mockReturnValueOnce({ returning })
    const values = vi.fn().mockReturnValueOnce({ onConflictDoUpdate })
    vi.mocked(db.insert).mockReturnValueOnce({ values } as never)

    const claimed = await claimReservationDigests([KEY], {
      sentAt: SENT_AT,
      periodStart: PERIOD_START,
    })

    const conflict = onConflictDoUpdate.mock.calls[0]?.[0] as {
      target: unknown
      set: unknown
      setWhere: SQL
    }
    const setWhere = new PgDialect().sqlToQuery(conflict.setWhere)
    expect(claimed).toEqual([KEY])
    expect(vi.mocked(db.insert)).toHaveBeenCalledWith(reservationDigests)
    expect(values).toHaveBeenCalledWith([{ ...KEY, lastSentAt: SENT_AT }])
    expect(conflict.target).toEqual([reservationDigests.listId, reservationDigests.userId])
    expect(conflict.set).toEqual({ lastSentAt: SENT_AT, updatedAt: SENT_AT })
    expect(setWhere.sql).toBe('"reservation_digests"."last_sent_at" <= $1')
    expect(setWhere.params).toEqual([PERIOD_START.toISOString()])
  })
})

describe('deleteReservationDigestsByUserId', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('deletes every digest row of the user', async () => {
    const where = vi.fn().mockResolvedValueOnce(undefined)
    vi.mocked(db.delete).mockReturnValueOnce({ where } as never)

    await deleteReservationDigestsByUserId(KEY.userId)

    const condition = new PgDialect().sqlToQuery(where.mock.calls[0]?.[0] as SQL)
    expect(vi.mocked(db.delete)).toHaveBeenCalledWith(reservationDigests)
    expect(condition.sql).toBe('"reservation_digests"."user_id" = $1')
    expect(condition.params).toEqual([KEY.userId])
  })
})
