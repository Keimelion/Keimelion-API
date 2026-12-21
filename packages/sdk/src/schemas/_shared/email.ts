import { z } from 'zod'

// RFC 5321 path limit; every email column in the API is varchar(254).
export const EMAIL_MAX_LENGTH = 254

// Normalise before validating: z.email() alone would reject surrounding whitespace.
export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(
    z.email().max(EMAIL_MAX_LENGTH, `Email must be at most ${String(EMAIL_MAX_LENGTH)} characters`),
  )

export type EmailInput = z.input<typeof emailSchema>
export type EmailParsed = z.output<typeof emailSchema>
