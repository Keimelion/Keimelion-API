import { z } from 'zod'
import { emailSchema } from '../_shared/email.js'
import { messageResponseSchema } from '../_shared/message-response.js'
import { passwordSchema } from '../_shared/password.js'

export const EMAIL_CHANGE_TOKEN_TTL_HOURS = 1

export const usersRequestEmailChangeRequestSchema = z.object({
  newEmail: emailSchema,
  currentPassword: passwordSchema,
})

export type UsersRequestEmailChangeRequestInput = z.input<
  typeof usersRequestEmailChangeRequestSchema
>
export type UsersRequestEmailChangeRequestParsed = z.output<
  typeof usersRequestEmailChangeRequestSchema
>

export const usersRequestEmailChangeResponseSchema = messageResponseSchema

export type UsersRequestEmailChangeResponseInput = z.input<
  typeof usersRequestEmailChangeResponseSchema
>
export type UsersRequestEmailChangeResponseParsed = z.output<
  typeof usersRequestEmailChangeResponseSchema
>
