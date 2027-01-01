import { z } from 'zod'
import { currentUserDetailSchema } from '../_shared/current-user-detail.js'

export const usersGetProfileResponseSchema = z.object({
  user: currentUserDetailSchema,
})

export type UsersGetProfileResponseInput = z.input<typeof usersGetProfileResponseSchema>
export type UsersGetProfileResponseParsed = z.output<typeof usersGetProfileResponseSchema>
