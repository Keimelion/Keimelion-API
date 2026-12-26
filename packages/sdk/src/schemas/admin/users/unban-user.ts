import { z } from 'zod'
import { adminUserDetailSchema } from './admin-user-detail.js'

export const adminUsersUnbanResponseSchema = z.object({
  user: adminUserDetailSchema,
})

export type AdminUsersUnbanResponseInput = z.input<typeof adminUsersUnbanResponseSchema>
export type AdminUsersUnbanResponseParsed = z.output<typeof adminUsersUnbanResponseSchema>
