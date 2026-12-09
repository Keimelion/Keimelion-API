import { describe, it, expect } from 'vitest'
import { subtractDays, subtractMonths, toUtcIsoDate } from './time.js'

describe('subtractDays', () => {
  it('moves back by whole 24-hour days, across month and year boundaries', () => {
    expect(subtractDays(new Date('2027-01-01T00:30:00.000Z'), 1)).toEqual(
      new Date('2026-12-31T00:30:00.000Z'),
    )
    expect(subtractDays(new Date('2027-03-01T10:00:00.000Z'), 30)).toEqual(
      new Date('2027-01-30T10:00:00.000Z'),
    )
  })
})

describe('subtractMonths', () => {
  it('keeps the day and time of day when the target month has it', () => {
    expect(subtractMonths(new Date('2027-08-15T10:00:00.000Z'), 6)).toEqual(
      new Date('2027-02-15T10:00:00.000Z'),
    )
  })

  it('clamps to the last day of a shorter target month instead of overflowing', () => {
    expect(subtractMonths(new Date('2027-08-31T10:00:00.000Z'), 6)).toEqual(
      new Date('2027-02-28T10:00:00.000Z'),
    )
  })

  it('clamps to Feb 29 on a leap year', () => {
    expect(subtractMonths(new Date('2028-08-31T10:00:00.000Z'), 6)).toEqual(
      new Date('2028-02-29T10:00:00.000Z'),
    )
  })

  it('crosses year boundaries', () => {
    expect(subtractMonths(new Date('2027-03-31T00:00:00.000Z'), 18)).toEqual(
      new Date('2025-09-30T00:00:00.000Z'),
    )
  })
})

describe('toUtcIsoDate', () => {
  it('returns the UTC calendar date', () => {
    expect(toUtcIsoDate(new Date('2027-02-28T23:30:00.000Z'))).toBe('2027-02-28')
  })
})
