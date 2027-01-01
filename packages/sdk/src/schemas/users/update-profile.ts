import { z } from 'zod'
import { LOCALES } from '../../enums/locale.js'
import { supportedCurrencyEnum } from '../_shared/currency.js'
import { emailPreferencesPatchSchema } from '../_shared/email-preferences.js'
import { currentUserDetailSchema } from '../_shared/current-user-detail.js'
import { usernameSchema } from '../_shared/username.js'

// JSON contract. The same fields can be sent as multipart/form-data with an `image` file;
// a null username and emailPreferences can only be sent as JSON.
// isMarketingOptedIn and emailPreferences.news write the same preference: news wins when both are sent.
export const usersUpdateProfileRequestSchema = z.object({
  username: usernameSchema.nullable().optional(),
  isMarketingOptedIn: z.boolean().optional(),
  emailPreferences: emailPreferencesPatchSchema.optional(),
  locale: z.enum(LOCALES).optional(),
  defaultCurrency: supportedCurrencyEnum.optional(),
  clearAvatar: z.boolean().optional(),
})

export type UsersUpdateProfileRequestInput = z.input<typeof usersUpdateProfileRequestSchema>
export type UsersUpdateProfileRequestParsed = z.output<typeof usersUpdateProfileRequestSchema>

export const usersUpdateProfileResponseSchema = z.object({
  user: currentUserDetailSchema,
})

export type UsersUpdateProfileResponseInput = z.input<typeof usersUpdateProfileResponseSchema>
export type UsersUpdateProfileResponseParsed = z.output<typeof usersUpdateProfileResponseSchema>
