import { z } from 'zod'
import { adminUserDetailSchema } from './admin-user-detail.js'

export const adminUsersVerifyEmailResponseSchema = z.object({
  user: adminUserDetailSchema,
})

export type AdminUsersVerifyEmailResponseInput = z.input<typeof adminUsersVerifyEmailResponseSchema>
export type AdminUsersVerifyEmailResponseParsed = z.output<
  typeof adminUsersVerifyEmailResponseSchema
>
