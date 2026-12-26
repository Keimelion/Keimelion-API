import { z } from 'zod'
import { emailSchema } from '../_shared/email.js'
import { collaboratorDetailSchema } from '../_shared/list-member.js'

export const collaboratorsCreateInviteRequestSchema = z.strictObject({
  email: emailSchema,
})

export type CollaboratorsCreateInviteRequestInput = z.input<
  typeof collaboratorsCreateInviteRequestSchema
>
export type CollaboratorsCreateInviteRequestParsed = z.output<
  typeof collaboratorsCreateInviteRequestSchema
>

export const collaboratorsCreateInviteResponseSchema = z.object({
  invite: collaboratorDetailSchema,
})

export type CollaboratorsCreateInviteResponseInput = z.input<
  typeof collaboratorsCreateInviteResponseSchema
>
export type CollaboratorsCreateInviteResponseParsed = z.output<
  typeof collaboratorsCreateInviteResponseSchema
>
