import { z } from 'zod'
import { isoDateTimeSchema } from '../_shared/timestamp.js'
import { loginResponseSchema } from './login.js'

// Opens a session in the browser extension from a web app session, without sharing it: the API
// rotates a refresh token on every use, so two holders of one token would sign each other out.
// The signed-in web app asks for a single-use code and hands it to the extension, which trades it
// for a session of its own.

export const EXTENSION_CODE_HEX_LENGTH = 64

// How long a code can be exchanged. The web app sends it to the extension right away.
export const EXTENSION_CODE_TTL_SECONDS = 60

const EXTENSION_CODE_HEX_REGEX = /^[a-f0-9]+$/
const EXTENSION_CODE_HEX_MESSAGE = 'code must be a hex-encoded value'

export const extensionCodeSchema = z
  .string()
  .length(EXTENSION_CODE_HEX_LENGTH)
  .regex(EXTENSION_CODE_HEX_REGEX, EXTENSION_CODE_HEX_MESSAGE)

export type ExtensionCodeInput = z.input<typeof extensionCodeSchema>
export type ExtensionCodeParsed = z.output<typeof extensionCodeSchema>

// POST /v1/auth/extension-codes, authenticated, no body. The code is returned once and only its
// hash is stored. An unverified account past its deadline gets EMAIL_NOT_VERIFIED, as a refresh.
export const extensionCodeCreateResponseSchema = z.object({
  code: extensionCodeSchema,
  expiresAt: isoDateTimeSchema,
})

export type ExtensionCodeCreateResponseInput = z.input<typeof extensionCodeCreateResponseSchema>
export type ExtensionCodeCreateResponseParsed = z.output<typeof extensionCodeCreateResponseSchema>

// POST /v1/auth/extension-codes/exchange, public. A used, expired or unknown code gets a 400
// INVALID_EXTENSION_CODE; the account checks of a login apply (EMAIL_NOT_VERIFIED, ACCOUNT_BANNED).
export const extensionCodeExchangeRequestSchema = z.strictObject({
  code: extensionCodeSchema,
})

export type ExtensionCodeExchangeRequestInput = z.input<typeof extensionCodeExchangeRequestSchema>
export type ExtensionCodeExchangeRequestParsed = z.output<typeof extensionCodeExchangeRequestSchema>

// A new session, independent of the web app's: same shape as a login.
export const extensionCodeExchangeResponseSchema = loginResponseSchema

export type ExtensionCodeExchangeResponseInput = z.input<typeof extensionCodeExchangeResponseSchema>
export type ExtensionCodeExchangeResponseParsed = z.output<
  typeof extensionCodeExchangeResponseSchema
>
