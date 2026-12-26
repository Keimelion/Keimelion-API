import { z } from 'zod'
import { LOCALES } from '../../enums/locale.js'
import { isoDateSchema } from './timestamp.js'

export const MAX_LIST_TITLE_LENGTH = 200
export const MAX_LIST_DESCRIPTION_LENGTH = 5000
export const MAX_LIST_PERSONAL_NOTE_LENGTH = 240

export const MIN_LIST_EVENT_DATE = '2000-01-01'
export const MAX_LIST_EVENT_DATE = '2100-12-31'

export const LIST_SORT_FIELDS = ['createdAt', 'updatedAt', 'title', 'eventDate'] as const

export const listTitleSchema = z.string().trim().min(1).max(MAX_LIST_TITLE_LENGTH)

export type ListTitleInput = z.input<typeof listTitleSchema>
export type ListTitleParsed = z.output<typeof listTitleSchema>

export const listDescriptionSchema = z
  .string()
  .trim()
  .max(
    MAX_LIST_DESCRIPTION_LENGTH,
    `description must contain at most ${String(MAX_LIST_DESCRIPTION_LENGTH)} characters`,
  )
  .nullable()
  .transform((value) => (value === '' ? null : value))

export type ListDescriptionInput = z.input<typeof listDescriptionSchema>
export type ListDescriptionParsed = z.output<typeof listDescriptionSchema>

export const listPersonalNoteSchema = z
  .string()
  .trim()
  .max(
    MAX_LIST_PERSONAL_NOTE_LENGTH,
    `personalNote must contain at most ${String(MAX_LIST_PERSONAL_NOTE_LENGTH)} characters`,
  )
  .nullable()
  .transform((value) => (value === '' ? null : value))

export type ListPersonalNoteInput = z.input<typeof listPersonalNoteSchema>
export type ListPersonalNoteParsed = z.output<typeof listPersonalNoteSchema>

// The language a list is written in, not the interface locale of its owner.
export const listLanguageSchema = z.enum(LOCALES)

export type ListLanguageInput = z.input<typeof listLanguageSchema>
export type ListLanguageParsed = z.output<typeof listLanguageSchema>

export const listOccasionTypeIdSchema = z.guid().nullable()

export type ListOccasionTypeIdInput = z.input<typeof listOccasionTypeIdSchema>
export type ListOccasionTypeIdParsed = z.output<typeof listOccasionTypeIdSchema>

export const listEventDateSchema = isoDateSchema
  .refine((value) => value >= MIN_LIST_EVENT_DATE, {
    error: `eventDate must be on or after ${MIN_LIST_EVENT_DATE}`,
  })
  .refine((value) => value <= MAX_LIST_EVENT_DATE, {
    error: `eventDate must be on or before ${MAX_LIST_EVENT_DATE}`,
  })
  .nullable()

export type ListEventDateInput = z.input<typeof listEventDateSchema>
export type ListEventDateParsed = z.output<typeof listEventDateSchema>
