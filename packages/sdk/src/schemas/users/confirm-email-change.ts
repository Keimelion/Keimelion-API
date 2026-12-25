import { z } from 'zod'
import { messageResponseSchema } from '../_shared/message-response.js'

const EMAIL_CHANGE_TOKEN_PATTERN = /^[a-f0-9]{64}$/

export const usersConfirmEmailChangeRequestSchema = z.object({
  token: z.string().regex(EMAIL_CHANGE_TOKEN_PATTERN),
})

export type UsersConfirmEmailChangeRequestInput = z.input<
  typeof usersConfirmEmailChangeRequestSchema
>
export type UsersConfirmEmailChangeRequestParsed = z.output<
  typeof usersConfirmEmailChangeRequestSchema
>

export const usersConfirmEmailChangeResponseSchema = messageResponseSchema

export type UsersConfirmEmailChangeResponseInput = z.input<
  typeof usersConfirmEmailChangeResponseSchema
>
export type UsersConfirmEmailChangeResponseParsed = z.output<
  typeof usersConfirmEmailChangeResponseSchema
>
