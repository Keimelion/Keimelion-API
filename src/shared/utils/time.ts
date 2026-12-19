export const ONE_SECOND_MS = 1000
export const ONE_MINUTE_MS = 60 * ONE_SECOND_MS
export const ONE_HOUR_MS = 60 * ONE_MINUTE_MS
export const ONE_DAY_MS = 24 * ONE_HOUR_MS

const ISO_DATE_LENGTH = 'YYYY-MM-DD'.length

export function subtractDays(date: Date, days: number): Date {
  return new Date(date.getTime() - days * ONE_DAY_MS)
}

// Calendar months, clamped to the target month's last day: Aug 31 minus 6 months is Feb 28, not the
// Mar 3 that a bare setUTCMonth overflows to.
export function subtractMonths(date: Date, months: number): Date {
  const result = new Date(date)
  const dayOfMonth = result.getUTCDate()
  result.setUTCDate(1)
  result.setUTCMonth(result.getUTCMonth() - months)
  result.setUTCDate(Math.min(dayOfMonth, daysInUtcMonth(result)))
  return result
}

function daysInUtcMonth(date: Date): number {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate()
}

export function toUtcIsoDate(date: Date): string {
  return date.toISOString().slice(0, ISO_DATE_LENGTH)
}
