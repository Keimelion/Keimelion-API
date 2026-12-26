import { z } from 'zod'
import { LIST_USER_ROLE_VALUES } from '../../enums/list-user-role.js'
import { isoDateTimeSchema } from '../_shared/timestamp.js'
import { publicUserSummarySchema } from '../public/get-public-list.js'

// A pending, unexpired invitation as its invitee sees it. invitedEmail is the address the
// invitation was sent to; inviter is null once the inviter's account is gone.
export const receivedInviteSummarySchema = z.object({
  id: z.guid(),
  list: z.object({
    id: z.guid(),
    title: z.string(),
    occasionTypeId: z.guid().nullable(),
  }),
  inviter: publicUserSummarySchema.nullable(),
  invitedEmail: z.string(),
  role: z.enum(LIST_USER_ROLE_VALUES),
  createdAt: isoDateTimeSchema,
  expiresAt: isoDateTimeSchema,
})

export type ReceivedInviteSummaryInput = z.input<typeof receivedInviteSummarySchema>
export type ReceivedInviteSummaryParsed = z.output<typeof receivedInviteSummarySchema>
