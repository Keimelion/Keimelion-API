import { HttpMethod } from '../../../enums/http.js'
import { messageResponseSchema } from '../../../schemas/_shared/message-response.js'
import type { MessageResponseParsed } from '../../../schemas/_shared/message-response.js'
import {
  adminUsersGetResponseSchema,
  adminUsersListResponseSchema,
} from '../../../schemas/admin/users/admin-user-detail.js'
import type {
  AdminUsersGetResponseParsed,
  AdminUsersListFilters,
  AdminUsersListQueryInput,
  AdminUsersListResponseParsed,
} from '../../../schemas/admin/users/admin-user-detail.js'
import { adminUsersBanResponseSchema } from '../../../schemas/admin/users/ban-user.js'
import type {
  AdminUsersBanRequestInput,
  AdminUsersBanResponseParsed,
} from '../../../schemas/admin/users/ban-user.js'
import { adminUsersCreateResponseSchema } from '../../../schemas/admin/users/create-user.js'
import type {
  AdminUsersCreateRequestInput,
  AdminUsersCreateResponseParsed,
} from '../../../schemas/admin/users/create-user.js'
import { adminUsersResendInvitationResponseSchema } from '../../../schemas/admin/users/resend-invitation.js'
import type { AdminUsersResendInvitationResponseParsed } from '../../../schemas/admin/users/resend-invitation.js'
import { adminUsersUnbanResponseSchema } from '../../../schemas/admin/users/unban-user.js'
import type { AdminUsersUnbanResponseParsed } from '../../../schemas/admin/users/unban-user.js'
import { adminUsersUpdateResponseSchema } from '../../../schemas/admin/users/update-user.js'
import type {
  AdminUsersUpdateRequestInput,
  AdminUsersUpdateResponseParsed,
} from '../../../schemas/admin/users/update-user.js'
import { adminUsersVerifyEmailResponseSchema } from '../../../schemas/admin/users/verify-email.js'
import type { AdminUsersVerifyEmailResponseParsed } from '../../../schemas/admin/users/verify-email.js'
import type { HttpClient } from '../../_core/http-client.js'
import { AdminUsersPaths } from './admin-users.paths.js'

export interface AdminUsersClient {
  list(
    query?: AdminUsersListQueryInput & AdminUsersListFilters,
  ): Promise<AdminUsersListResponseParsed>
  create(input: AdminUsersCreateRequestInput): Promise<AdminUsersCreateResponseParsed>
  get(id: string): Promise<AdminUsersGetResponseParsed>
  update(id: string, input: AdminUsersUpdateRequestInput): Promise<AdminUsersUpdateResponseParsed>
  delete(id: string): Promise<MessageResponseParsed>
  resendInvitation(id: string): Promise<AdminUsersResendInvitationResponseParsed>
  verifyEmail(id: string): Promise<AdminUsersVerifyEmailResponseParsed>
  ban(id: string, input: AdminUsersBanRequestInput): Promise<AdminUsersBanResponseParsed>
  unban(id: string): Promise<AdminUsersUnbanResponseParsed>
}

export function createAdminUsersClient(http: HttpClient): AdminUsersClient {
  return {
    list: (query = {}) =>
      http.request({
        method: HttpMethod.GET,
        path: AdminUsersPaths.LIST,
        query,
        responseSchema: adminUsersListResponseSchema,
      }),
    create: (input) =>
      http.request({
        method: HttpMethod.POST,
        path: AdminUsersPaths.CREATE,
        body: input,
        responseSchema: adminUsersCreateResponseSchema,
      }),
    get: (id) =>
      http.request({
        method: HttpMethod.GET,
        path: AdminUsersPaths.GET,
        pathParams: { id },
        responseSchema: adminUsersGetResponseSchema,
      }),
    update: (id, input) =>
      http.request({
        method: HttpMethod.PATCH,
        path: AdminUsersPaths.UPDATE,
        pathParams: { id },
        body: input,
        responseSchema: adminUsersUpdateResponseSchema,
      }),
    delete: (id) =>
      http.request({
        method: HttpMethod.DELETE,
        path: AdminUsersPaths.DELETE,
        pathParams: { id },
        responseSchema: messageResponseSchema,
      }),
    resendInvitation: (id) =>
      http.request({
        method: HttpMethod.POST,
        path: AdminUsersPaths.RESEND_INVITATION,
        pathParams: { id },
        responseSchema: adminUsersResendInvitationResponseSchema,
      }),
    verifyEmail: (id) =>
      http.request({
        method: HttpMethod.POST,
        path: AdminUsersPaths.VERIFY_EMAIL,
        pathParams: { id },
        responseSchema: adminUsersVerifyEmailResponseSchema,
      }),
    ban: (id, input) =>
      http.request({
        method: HttpMethod.PATCH,
        path: AdminUsersPaths.BAN,
        pathParams: { id },
        body: input,
        responseSchema: adminUsersBanResponseSchema,
      }),
    unban: (id) =>
      http.request({
        method: HttpMethod.PATCH,
        path: AdminUsersPaths.UNBAN,
        pathParams: { id },
        responseSchema: adminUsersUnbanResponseSchema,
      }),
  }
}
