import type { z } from 'zod'
import { paginatedResponseSchema, paginationQuerySchema } from '../_shared/pagination.js'
import { receivedInviteSummarySchema } from './received-invite.js'

export const collaboratorsListInvitesQuerySchema = paginationQuerySchema

export type CollaboratorsListInvitesQueryInput = z.input<typeof collaboratorsListInvitesQuerySchema>
export type CollaboratorsListInvitesQueryParsed = z.output<
  typeof collaboratorsListInvitesQuerySchema
>

// Newest first.
export const collaboratorsListInvitesResponseSchema = paginatedResponseSchema(
  receivedInviteSummarySchema,
)

export type CollaboratorsListInvitesResponseInput = z.input<
  typeof collaboratorsListInvitesResponseSchema
>
export type CollaboratorsListInvitesResponseParsed = z.output<
  typeof collaboratorsListInvitesResponseSchema
>
