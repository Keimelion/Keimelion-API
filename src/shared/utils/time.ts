export const ONE_SECOND_MS = 1000
export const ONE_MINUTE_MS = 60 * ONE_SECOND_MS
export const ONE_HOUR_MS = 60 * ONE_MINUTE_MS
export const ONE_DAY_MS = 24 * ONE_HOUR_MS

const ISO_DATE_LENGTH = 'YYYY-MM-DD'.length

export function subtractMonths(date: Date, months: number): Date {
  const result = new Date(date)
  result.setUTCMonth(result.getUTCMonth() - months)
  return result
}

export function toUtcIsoDate(date: Date): string {
  return date.toISOString().slice(0, ISO_DATE_LENGTH)
}
