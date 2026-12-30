import { z } from 'zod'
import { loginResponseSchema } from './login.js'

export const OAUTH_CODE_MAX_LENGTH = 512

// RFC 7636, section 4.1
const PKCE_CODE_VERIFIER_REGEX = /^[\w.~-]{43,128}$/
const PKCE_CODE_VERIFIER_MESSAGE =
  'codeVerifier must be 43-128 letters, digits, dashes, dots, underscores or tildes'

// POST /v1/auth/oauth/google, public. The web app sends the visitor to Google with a PKCE challenge,
// and Google sends them back to its /auth/google/callback page with this single-use code.
export const googleLoginRequestSchema = z.strictObject({
  code: z.string().min(1).max(OAUTH_CODE_MAX_LENGTH),
  codeVerifier: z.string().regex(PKCE_CODE_VERIFIER_REGEX, PKCE_CODE_VERIFIER_MESSAGE),
})

export type GoogleLoginRequestInput = z.input<typeof googleLoginRequestSchema>
export type GoogleLoginRequestParsed = z.output<typeof googleLoginRequestSchema>

// Same session as a login. isNewAccount: this first sign-in created the account.
export const googleLoginResponseSchema = loginResponseSchema.extend({
  isNewAccount: z.boolean(),
})

export type GoogleLoginResponseInput = z.input<typeof googleLoginResponseSchema>
export type GoogleLoginResponseParsed = z.output<typeof googleLoginResponseSchema>
