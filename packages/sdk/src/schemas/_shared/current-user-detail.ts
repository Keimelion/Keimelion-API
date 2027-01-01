import { z } from 'zod'
import { EXTERNAL_PROVIDER_VALUES } from '../../enums/auth-provider.js'
import { userDetailSchema } from './user-detail.js'

// The signed-in user as they see themselves. The ways they sign in are theirs to know: userDetailSchema
// also describes other people (the owner of a list), so it never carries them.
// authProvider only says how the account was created: read hasPassword to know whether a password exists.
export const currentUserDetailSchema = userDetailSchema.extend({
  hasPassword: z.boolean(),
  linkedProviders: z.array(z.enum(EXTERNAL_PROVIDER_VALUES)),
})

export type CurrentUserDetailInput = z.input<typeof currentUserDetailSchema>
export type CurrentUserDetailParsed = z.output<typeof currentUserDetailSchema>
