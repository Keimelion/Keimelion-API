import { z } from 'zod'
import { loginResponseSchema } from './login.js'

export const AUTHORIZATION_CODE_MAX_LENGTH = 2048

// RFC 7636, section 4.1
const PKCE_CODE_VERIFIER_REGEX = /^[\w.~-]{43,128}$/
const PKCE_CODE_VERIFIER_MESSAGE =
  'codeVerifier must be 43-128 letters, digits, dashes, dots, underscores or tildes'

// POST /v1/auth/oauth/:provider, public. The web app sends the visitor to the provider with a PKCE
// challenge, and the provider sends them back to /auth/<provider>/callback with this single-use code.
// acceptsTerms: they started from a page that shows the terms. Without it, no account is ever created.
export const externalLoginRequestSchema = z.strictObject({
  code: z.string().min(1).max(AUTHORIZATION_CODE_MAX_LENGTH),
  codeVerifier: z.string().regex(PKCE_CODE_VERIFIER_REGEX, PKCE_CODE_VERIFIER_MESSAGE),
  acceptsTerms: z.boolean(),
})

export type ExternalLoginRequestInput = z.input<typeof externalLoginRequestSchema>
export type ExternalLoginRequestParsed = z.output<typeof externalLoginRequestSchema>

// Same session as a login. isNewAccount: this first sign-in created the account.
export const externalLoginResponseSchema = loginResponseSchema.extend({
  isNewAccount: z.boolean(),
})

export type ExternalLoginResponseInput = z.input<typeof externalLoginResponseSchema>
export type ExternalLoginResponseParsed = z.output<typeof externalLoginResponseSchema>
