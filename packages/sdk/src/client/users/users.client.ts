import type { ExternalProvider } from '../../enums/auth-provider.js'
import { HttpMethod } from '../../enums/http.js'
import { messageResponseSchema } from '../../schemas/_shared/message-response.js'
import type { MessageResponseParsed } from '../../schemas/_shared/message-response.js'
import { noContentResponseSchema } from '../../schemas/_shared/no-content.js'
import type { NoContentResponseParsed } from '../../schemas/_shared/no-content.js'
import type { UsersChangePasswordRequestInput } from '../../schemas/users/change-password.js'
import { usersConfirmEmailChangeResponseSchema } from '../../schemas/users/confirm-email-change.js'
import type {
  UsersConfirmEmailChangeRequestInput,
  UsersConfirmEmailChangeResponseParsed,
} from '../../schemas/users/confirm-email-change.js'
import { usersGetProfileResponseSchema } from '../../schemas/users/get-profile.js'
import type { UsersGetProfileResponseParsed } from '../../schemas/users/get-profile.js'
import { usersListReservationsResponseSchema } from '../../schemas/users/list-reservations.js'
import type {
  UsersListReservationsQueryInput,
  UsersListReservationsResponseParsed,
} from '../../schemas/users/list-reservations.js'
import { usersListViewedListsResponseSchema } from '../../schemas/users/list-viewed-lists.js'
import type {
  UsersListViewedListsQueryInput,
  UsersListViewedListsResponseParsed,
} from '../../schemas/users/list-viewed-lists.js'
import { usersRequestEmailChangeResponseSchema } from '../../schemas/users/request-email-change.js'
import type {
  UsersRequestEmailChangeRequestInput,
  UsersRequestEmailChangeResponseParsed,
} from '../../schemas/users/request-email-change.js'
import { usersSignInMethodsResponseSchema } from '../../schemas/users/sign-in-methods.js'
import type {
  UsersLinkProviderRequestInput,
  UsersSetPasswordRequestInput,
  UsersSignInMethodsResponseParsed,
  UsersUnlinkProviderRequestInput,
} from '../../schemas/users/sign-in-methods.js'
import { usersUpdateProfileResponseSchema } from '../../schemas/users/update-profile.js'
import type {
  UsersUpdateProfileRequestInput,
  UsersUpdateProfileResponseParsed,
} from '../../schemas/users/update-profile.js'
import type { HttpClient } from '../_core/http-client.js'
import type { UsersExportQueryInput } from '../../schemas/users/export-data.js'
import { UsersPaths } from './users.paths.js'

export interface UsersClient {
  // Returns the raw file (JSON by default, ZIP of CSVs with `format: 'csv'`), never parsed.
  exportData(query?: UsersExportQueryInput): Promise<Blob>
  getProfile(): Promise<UsersGetProfileResponseParsed>
  updateProfile(
    input: UsersUpdateProfileRequestInput | FormData,
  ): Promise<UsersUpdateProfileResponseParsed>
  deleteAccount(): Promise<MessageResponseParsed>
  changePassword(input: UsersChangePasswordRequestInput): Promise<MessageResponseParsed>
  // First password of an account created with an external provider. The session stays open.
  setPassword(input: UsersSetPasswordRequestInput): Promise<UsersSignInMethodsResponseParsed>
  linkProvider(
    provider: ExternalProvider,
    input: UsersLinkProviderRequestInput,
  ): Promise<UsersSignInMethodsResponseParsed>
  unlinkProvider(
    provider: ExternalProvider,
    input: UsersUnlinkProviderRequestInput,
  ): Promise<UsersSignInMethodsResponseParsed>
  // Emails a link to the new address; the current one stays active until the link is confirmed.
  requestEmailChange(
    input: UsersRequestEmailChangeRequestInput,
  ): Promise<UsersRequestEmailChangeResponseParsed>
  // Public: the token of the link is the only credential. Signs the user out everywhere.
  confirmEmailChange(
    input: UsersConfirmEmailChangeRequestInput,
  ): Promise<UsersConfirmEmailChangeResponseParsed>
  listReservations(
    query?: UsersListReservationsQueryInput,
  ): Promise<UsersListReservationsResponseParsed>
  listViewedLists(
    query?: UsersListViewedListsQueryInput,
  ): Promise<UsersListViewedListsResponseParsed>
  recordViewedList(slug: string): Promise<NoContentResponseParsed>
  removeViewedList(slug: string): Promise<NoContentResponseParsed>
}

export function createUsersClient(http: HttpClient): UsersClient {
  return {
    exportData: (query = {}) =>
      http.requestBlob({
        method: HttpMethod.GET,
        path: UsersPaths.EXPORT,
        query,
      }),
    getProfile: () =>
      http.request({
        method: HttpMethod.GET,
        path: UsersPaths.ME,
        responseSchema: usersGetProfileResponseSchema,
      }),
    updateProfile: (input) =>
      http.request({
        method: HttpMethod.PATCH,
        path: UsersPaths.UPDATE_ME,
        body: input,
        responseSchema: usersUpdateProfileResponseSchema,
      }),
    deleteAccount: () =>
      http.request({
        method: HttpMethod.DELETE,
        path: UsersPaths.DELETE_ME,
        responseSchema: messageResponseSchema,
      }),
    changePassword: (input) =>
      http.request({
        method: HttpMethod.POST,
        path: UsersPaths.CHANGE_PASSWORD,
        body: input,
        responseSchema: messageResponseSchema,
      }),
    setPassword: (input) =>
      http.request({
        method: HttpMethod.POST,
        path: UsersPaths.SET_PASSWORD,
        body: input,
        responseSchema: usersSignInMethodsResponseSchema,
      }),
    linkProvider: (provider, input) =>
      http.request({
        method: HttpMethod.POST,
        path: UsersPaths.LINK_PROVIDER,
        pathParams: { provider },
        body: input,
        responseSchema: usersSignInMethodsResponseSchema,
      }),
    unlinkProvider: (provider, input) =>
      http.request({
        method: HttpMethod.POST,
        path: UsersPaths.UNLINK_PROVIDER,
        pathParams: { provider },
        body: input,
        responseSchema: usersSignInMethodsResponseSchema,
      }),
    requestEmailChange: (input) =>
      http.request({
        method: HttpMethod.POST,
        path: UsersPaths.REQUEST_EMAIL_CHANGE,
        body: input,
        responseSchema: usersRequestEmailChangeResponseSchema,
      }),
    confirmEmailChange: (input) =>
      http.request({
        method: HttpMethod.POST,
        path: UsersPaths.CONFIRM_EMAIL_CHANGE,
        body: input,
        responseSchema: usersConfirmEmailChangeResponseSchema,
      }),
    listReservations: (query = {}) =>
      http.request({
        method: HttpMethod.GET,
        path: UsersPaths.RESERVATIONS,
        query,
        responseSchema: usersListReservationsResponseSchema,
      }),
    listViewedLists: (query = {}) =>
      http.request({
        method: HttpMethod.GET,
        path: UsersPaths.VIEWED_LISTS,
        query,
        responseSchema: usersListViewedListsResponseSchema,
      }),
    recordViewedList: (slug) =>
      http.request({
        method: HttpMethod.PUT,
        path: UsersPaths.VIEWED_LIST,
        pathParams: { slug },
        responseSchema: noContentResponseSchema,
      }),
    removeViewedList: (slug) =>
      http.request({
        method: HttpMethod.DELETE,
        path: UsersPaths.VIEWED_LIST,
        pathParams: { slug },
        responseSchema: noContentResponseSchema,
      }),
  }
}
