import { z } from 'zod'
import { currentUserDetailSchema } from '../_shared/current-user-detail.js'
import { passwordSchema } from '../_shared/password.js'
import { externalGrantSchema } from '../auth/external-login.js'

// Every route below answers the updated user, so a client shows the new state without another request.
export const usersSignInMethodsResponseSchema = z.object({
  user: currentUserDetailSchema,
})

export type UsersSignInMethodsResponseInput = z.input<typeof usersSignInMethodsResponseSchema>
export type UsersSignInMethodsResponseParsed = z.output<typeof usersSignInMethodsResponseSchema>

// POST /v1/users/me/set-password. Only for an account without a password (409 PASSWORD_ALREADY_SET):
// changing one goes through change-password, which asks for the current one.
export const usersSetPasswordRequestSchema = z.strictObject({
  newPassword: passwordSchema,
})

export type UsersSetPasswordRequestInput = z.input<typeof usersSetPasswordRequestSchema>
export type UsersSetPasswordRequestParsed = z.output<typeof usersSetPasswordRequestSchema>

// POST /v1/users/me/linked-providers/:provider. The provider account may use another email.
// 409 OAUTH_ACCOUNT_IN_USE: it opens another Keimelion account. 409 OAUTH_PROVIDER_ALREADY_LINKED: the
// user already linked another account of this provider.
export const usersLinkProviderRequestSchema = externalGrantSchema

export type UsersLinkProviderRequestInput = z.input<typeof usersLinkProviderRequestSchema>
export type UsersLinkProviderRequestParsed = z.output<typeof usersLinkProviderRequestSchema>

// POST /v1/users/me/linked-providers/:provider/unlink. 409 LAST_SIGN_IN_METHOD without a password.
export const usersUnlinkProviderRequestSchema = z.strictObject({
  currentPassword: passwordSchema,
})

export type UsersUnlinkProviderRequestInput = z.input<typeof usersUnlinkProviderRequestSchema>
export type UsersUnlinkProviderRequestParsed = z.output<typeof usersUnlinkProviderRequestSchema>
