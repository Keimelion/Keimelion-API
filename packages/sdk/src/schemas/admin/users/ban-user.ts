import { z } from 'zod'
import { adminUserDetailSchema } from './admin-user-detail.js'

export const BAN_REASON_MAX_LENGTH = 500

export const adminUsersBanRequestSchema = z.strictObject({
  reason: z.string().trim().min(1).max(BAN_REASON_MAX_LENGTH),
})

export type AdminUsersBanRequestInput = z.input<typeof adminUsersBanRequestSchema>
export type AdminUsersBanRequestParsed = z.output<typeof adminUsersBanRequestSchema>

export const adminUsersBanResponseSchema = z.object({
  user: adminUserDetailSchema,
})

export type AdminUsersBanResponseInput = z.input<typeof adminUsersBanResponseSchema>
export type AdminUsersBanResponseParsed = z.output<typeof adminUsersBanResponseSchema>
