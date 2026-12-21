import { z } from 'zod'
import { collaboratorInviteTokenSchema } from './invite-token.js'
import { receivedInviteSummarySchema } from './received-invite.js'

// POST with the token in the body so the secret never lands in a URL or an access log.
export const collaboratorsPreviewInviteRequestSchema = z.strictObject({
  token: collaboratorInviteTokenSchema,
})

export type CollaboratorsPreviewInviteRequestInput = z.input<
  typeof collaboratorsPreviewInviteRequestSchema
>
export type CollaboratorsPreviewInviteRequestParsed = z.output<
  typeof collaboratorsPreviewInviteRequestSchema
>

export const collaboratorsPreviewInviteResponseSchema = z.object({
  invite: receivedInviteSummarySchema,
})

export type CollaboratorsPreviewInviteResponseInput = z.input<
  typeof collaboratorsPreviewInviteResponseSchema
>
export type CollaboratorsPreviewInviteResponseParsed = z.output<
  typeof collaboratorsPreviewInviteResponseSchema
>
