import { z } from 'zod'

// Optional emails, both off by default. `news` is the marketing consent (same value as the legacy
// `isMarketingOptedIn`); `giftReserved` is the owner digest: at most one email a day per list, with
// the number of new reservations only, never which gift nor who.
export const emailPreferencesSchema = z.object({
  news: z.boolean(),
  giftReserved: z.boolean(),
})

export type EmailPreferencesInput = z.input<typeof emailPreferencesSchema>
export type EmailPreferencesParsed = z.output<typeof emailPreferencesSchema>

export const emailPreferencesPatchSchema = emailPreferencesSchema.partial()

export type EmailPreferencesPatchInput = z.input<typeof emailPreferencesPatchSchema>
export type EmailPreferencesPatchParsed = z.output<typeof emailPreferencesPatchSchema>
