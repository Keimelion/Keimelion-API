import { HttpMethod } from '../../enums/http.js'
import { noContentResponseSchema } from '../../schemas/_shared/no-content.js'
import type { NoContentResponseParsed } from '../../schemas/_shared/no-content.js'
import { collaboratorsAcceptInviteResponseSchema } from '../../schemas/collaborators/accept-invite.js'
import type {
  CollaboratorsAcceptInviteRequestInput,
  CollaboratorsAcceptInviteResponseParsed,
} from '../../schemas/collaborators/accept-invite.js'
import { collaboratorsCreateInviteResponseSchema } from '../../schemas/collaborators/create-invite.js'
import type {
  CollaboratorsCreateInviteRequestInput,
  CollaboratorsCreateInviteResponseParsed,
} from '../../schemas/collaborators/create-invite.js'
import type { CollaboratorsDeclineInviteRequestInput } from '../../schemas/collaborators/decline-invite.js'
import { collaboratorsListInvitesResponseSchema } from '../../schemas/collaborators/list-invites.js'
import type {
  CollaboratorsListInvitesQueryInput,
  CollaboratorsListInvitesResponseParsed,
} from '../../schemas/collaborators/list-invites.js'
import { collaboratorsPreviewInviteResponseSchema } from '../../schemas/collaborators/preview-invite.js'
import type {
  CollaboratorsPreviewInviteRequestInput,
  CollaboratorsPreviewInviteResponseParsed,
} from '../../schemas/collaborators/preview-invite.js'
import { collaboratorsResendInviteResponseSchema } from '../../schemas/collaborators/resend-invite.js'
import type { CollaboratorsResendInviteResponseParsed } from '../../schemas/collaborators/resend-invite.js'
import { RequestAuthMode } from '../_core/http-client.js'
import type { HttpClient } from '../_core/http-client.js'
import { CollaboratorsPaths } from './collaborators.paths.js'

export interface CollaboratorsClient {
  createInvite(
    id: string,
    input: CollaboratorsCreateInviteRequestInput,
  ): Promise<CollaboratorsCreateInviteResponseParsed>
  revokeInvite(id: string, inviteId: string): Promise<NoContentResponseParsed>
  resendInvite(id: string, inviteId: string): Promise<CollaboratorsResendInviteResponseParsed>
  remove(id: string, userId: string): Promise<NoContentResponseParsed>
  leave(id: string): Promise<NoContentResponseParsed>
  previewInvite(
    input: CollaboratorsPreviewInviteRequestInput,
  ): Promise<CollaboratorsPreviewInviteResponseParsed>
  acceptInvite(
    input: CollaboratorsAcceptInviteRequestInput,
  ): Promise<CollaboratorsAcceptInviteResponseParsed>
  declineInvite(input: CollaboratorsDeclineInviteRequestInput): Promise<NoContentResponseParsed>
  listMyInvites(
    query?: CollaboratorsListInvitesQueryInput,
  ): Promise<CollaboratorsListInvitesResponseParsed>
  acceptInviteById(inviteId: string): Promise<CollaboratorsAcceptInviteResponseParsed>
  declineInviteById(inviteId: string): Promise<NoContentResponseParsed>
}

export function createCollaboratorsClient(http: HttpClient): CollaboratorsClient {
  return {
    createInvite: (id, input) =>
      http.request({
        method: HttpMethod.POST,
        path: CollaboratorsPaths.CREATE_INVITE,
        pathParams: { id },
        body: input,
        responseSchema: collaboratorsCreateInviteResponseSchema,
      }),
    revokeInvite: (id, inviteId) =>
      http.request({
        method: HttpMethod.DELETE,
        path: CollaboratorsPaths.REVOKE_INVITE,
        pathParams: { id, inviteId },
        responseSchema: noContentResponseSchema,
      }),
    resendInvite: (id, inviteId) =>
      http.request({
        method: HttpMethod.POST,
        path: CollaboratorsPaths.RESEND_INVITE,
        pathParams: { id, inviteId },
        responseSchema: collaboratorsResendInviteResponseSchema,
      }),
    remove: (id, userId) =>
      http.request({
        method: HttpMethod.DELETE,
        path: CollaboratorsPaths.REMOVE_COLLABORATOR,
        pathParams: { id, userId },
        responseSchema: noContentResponseSchema,
      }),
    leave: (id) =>
      http.request({
        method: HttpMethod.DELETE,
        path: CollaboratorsPaths.LEAVE_LIST,
        pathParams: { id },
        responseSchema: noContentResponseSchema,
      }),
    previewInvite: (input) =>
      http.request({
        method: HttpMethod.POST,
        path: CollaboratorsPaths.PREVIEW_INVITE,
        body: input,
        auth: RequestAuthMode.NONE,
        responseSchema: collaboratorsPreviewInviteResponseSchema,
      }),
    acceptInvite: (input) =>
      http.request({
        method: HttpMethod.POST,
        path: CollaboratorsPaths.ACCEPT_INVITE,
        body: input,
        responseSchema: collaboratorsAcceptInviteResponseSchema,
      }),
    declineInvite: (input) =>
      http.request({
        method: HttpMethod.POST,
        path: CollaboratorsPaths.DECLINE_INVITE,
        body: input,
        auth: RequestAuthMode.NONE,
        responseSchema: noContentResponseSchema,
      }),
    listMyInvites: (query = {}) =>
      http.request({
        method: HttpMethod.GET,
        path: CollaboratorsPaths.LIST_MY_INVITES,
        query,
        responseSchema: collaboratorsListInvitesResponseSchema,
      }),
    acceptInviteById: (inviteId) =>
      http.request({
        method: HttpMethod.POST,
        path: CollaboratorsPaths.ACCEPT_INVITE_BY_ID,
        pathParams: { inviteId },
        responseSchema: collaboratorsAcceptInviteResponseSchema,
      }),
    declineInviteById: (inviteId) =>
      http.request({
        method: HttpMethod.POST,
        path: CollaboratorsPaths.DECLINE_INVITE_BY_ID,
        pathParams: { inviteId },
        responseSchema: noContentResponseSchema,
      }),
  }
}
