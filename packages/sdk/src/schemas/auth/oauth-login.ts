import { z } from 'zod'
import { loginResponseSchema } from './login.js'

export const OAUTH_CODE_MAX_LENGTH = 2048

// RFC 7636, section 4.1
const PKCE_CODE_VERIFIER_REGEX = /^[\w.~-]{43,128}$/
const PKCE_CODE_VERIFIER_MESSAGE =
  'codeVerifier must be 43-128 letters, digits, dashes, dots, underscores or tildes'

// POST /v1/auth/oauth/:provider, public. The web app sends the visitor to the provider with a PKCE
// challenge, and the provider sends them back to /auth/<provider>/callback with this single-use code.
export const oauthLoginRequestSchema = z.strictObject({
  code: z.string().min(1).max(OAUTH_CODE_MAX_LENGTH),
  codeVerifier: z.string().regex(PKCE_CODE_VERIFIER_REGEX, PKCE_CODE_VERIFIER_MESSAGE),
})

export type OauthLoginRequestInput = z.input<typeof oauthLoginRequestSchema>
export type OauthLoginRequestParsed = z.output<typeof oauthLoginRequestSchema>

// Same session as a login. isNewAccount: this first sign-in created the account.
export const oauthLoginResponseSchema = loginResponseSchema.extend({
  isNewAccount: z.boolean(),
})

export type OauthLoginResponseInput = z.input<typeof oauthLoginResponseSchema>
export type OauthLoginResponseParsed = z.output<typeof oauthLoginResponseSchema>
