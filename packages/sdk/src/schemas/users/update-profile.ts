import { z } from 'zod'
import { LOCALES } from '../../enums/locale.js'
import { supportedCurrencyEnum } from '../_shared/currency.js'
import { emailPreferencesPatchSchema } from '../_shared/email-preferences.js'
import { firstNameSchema, lastNameSchema } from '../_shared/personal-name.js'
import { userDetailSchema } from '../_shared/user-detail.js'
import { usernameSchema } from '../_shared/username.js'

// JSON contract. The same fields can be sent as multipart/form-data with an `image` file;
// a null username, firstName or lastName and emailPreferences can only be sent as JSON
// (an empty firstName or lastName clears it in both).
// isMarketingOptedIn and emailPreferences.news write the same preference: news wins when both are sent.
export const usersUpdateProfileRequestSchema = z.object({
  username: usernameSchema.nullable().optional(),
  firstName: firstNameSchema.optional(),
  lastName: lastNameSchema.optional(),
  isMarketingOptedIn: z.boolean().optional(),
  emailPreferences: emailPreferencesPatchSchema.optional(),
  locale: z.enum(LOCALES).optional(),
  defaultCurrency: supportedCurrencyEnum.optional(),
  clearAvatar: z.boolean().optional(),
})

export type UsersUpdateProfileRequestInput = z.input<typeof usersUpdateProfileRequestSchema>
export type UsersUpdateProfileRequestParsed = z.output<typeof usersUpdateProfileRequestSchema>

export const usersUpdateProfileResponseSchema = z.object({
  user: userDetailSchema,
})

export type UsersUpdateProfileResponseInput = z.input<typeof usersUpdateProfileResponseSchema>
export type UsersUpdateProfileResponseParsed = z.output<typeof usersUpdateProfileResponseSchema>
