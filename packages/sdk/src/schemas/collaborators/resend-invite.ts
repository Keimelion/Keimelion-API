import { z } from 'zod'
import { collaboratorDetailSchema } from '../_shared/list-member.js'

// Minimum delay between two emails of one invitation (creation or previous resend). A resend
// inside it answers 429 COLLAB_INVITE_RESEND_TOO_SOON with metadata.retryAfterSeconds.
export const COLLAB_INVITE_RESEND_COOLDOWN_SECONDS = 900

// A resend rotates the token (the link of the previous email stops working) and restarts the
// validity. A pending or expired invitation can be resent; an expired one becomes pending again,
// unless the list already has an editor or another pending invitation (409 COLLAB_ALREADY_MEMBER).
export const collaboratorsResendInviteResponseSchema = z.object({
  invite: collaboratorDetailSchema,
})

export type CollaboratorsResendInviteResponseInput = z.input<
  typeof collaboratorsResendInviteResponseSchema
>
export type CollaboratorsResendInviteResponseParsed = z.output<
  typeof collaboratorsResendInviteResponseSchema
>
