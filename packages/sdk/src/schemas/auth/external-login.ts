import { z } from 'zod'
import { loginResponseSchema } from './login.js'

export const AUTHORIZATION_CODE_MAX_LENGTH = 2048

// RFC 7636, section 4.1
const PKCE_CODE_VERIFIER_REGEX = /^[\w.~-]{43,128}$/
const PKCE_CODE_VERIFIER_MESSAGE =
  'codeVerifier must be 43-128 letters, digits, dashes, dots, underscores or tildes'

// What the provider hands back to /auth/<provider>/callback: the web app sent the visitor there with a
// PKCE challenge, and the code is single-use.
export const externalGrantSchema = z.strictObject({
  code: z.string().min(1).max(AUTHORIZATION_CODE_MAX_LENGTH),
  codeVerifier: z.string().regex(PKCE_CODE_VERIFIER_REGEX, PKCE_CODE_VERIFIER_MESSAGE),
})

export type ExternalGrantInput = z.input<typeof externalGrantSchema>
export type ExternalGrantParsed = z.output<typeof externalGrantSchema>

// POST /v1/auth/oauth/:provider, public.
// acceptsTerms: they started from a page that shows the terms. Without it, no account is ever created.
export const externalLoginRequestSchema = externalGrantSchema.extend({
  acceptsTerms: z.boolean(),
})

export type ExternalLoginRequestInput = z.input<typeof externalLoginRequestSchema>
export type ExternalLoginRequestParsed = z.output<typeof externalLoginRequestSchema>

// Same session as a login. isNewAccount: this first sign-in created the account.
// isNewlyLinked: it linked the provider to the existing account that uses the same email.
// isPasswordRemoved: that email had never been verified, so the password of the account was removed.
export const externalLoginResponseSchema = loginResponseSchema.extend({
  isNewAccount: z.boolean(),
  isNewlyLinked: z.boolean(),
  isPasswordRemoved: z.boolean(),
})

export type ExternalLoginResponseInput = z.input<typeof externalLoginResponseSchema>
export type ExternalLoginResponseParsed = z.output<typeof externalLoginResponseSchema>
