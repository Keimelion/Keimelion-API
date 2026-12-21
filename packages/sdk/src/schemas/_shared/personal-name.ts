import { z } from 'zod'

export const MAX_FIRST_NAME_LENGTH = 50
export const MAX_LAST_NAME_LENGTH = 50

// Optional personal name on the account, separate from the username. Trimmed; null or an empty
// string clears it.
export const firstNameSchema = z
  .string()
  .trim()
  .max(
    MAX_FIRST_NAME_LENGTH,
    `firstName must be at most ${String(MAX_FIRST_NAME_LENGTH)} characters`,
  )
  .nullable()
  .transform((value) => (value === '' ? null : value))

export type FirstNameInput = z.input<typeof firstNameSchema>
export type FirstNameParsed = z.output<typeof firstNameSchema>

export const lastNameSchema = z
  .string()
  .trim()
  .max(MAX_LAST_NAME_LENGTH, `lastName must be at most ${String(MAX_LAST_NAME_LENGTH)} characters`)
  .nullable()
  .transform((value) => (value === '' ? null : value))

export type LastNameInput = z.input<typeof lastNameSchema>
export type LastNameParsed = z.output<typeof lastNameSchema>
