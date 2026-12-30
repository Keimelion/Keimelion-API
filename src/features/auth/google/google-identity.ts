import { createRemoteJWKSet, jwtVerify } from 'jose'
import { z } from 'zod'
import { ErrorCode, HttpMethod } from '@keimelion/sdk/enums'
import { emailSchema } from '@keimelion/sdk/schemas'
import type { GoogleLoginRequestParsed } from '@keimelion/sdk/schemas'
import { env } from '../../../config/env.js'
import { readErrorName } from '../../../shared/utils/error.js'
import { logger } from '../../../shared/utils/logger.js'

const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token'
const GOOGLE_KEYS_URL = 'https://www.googleapis.com/oauth2/v3/certs'
const GOOGLE_ISSUERS = ['https://accounts.google.com', 'accounts.google.com']
const GOOGLE_TIMEOUT_MS = 5000
const GOOGLE_FAILURE_EVENT = 'auth_google_unavailable'
const REJECTED_CODE_ERROR = 'invalid_grant'

// Page of the web app Google sends the visitor back to: an authorized redirect URI of the OAuth client.
const GOOGLE_CALLBACK_PATH = '/auth/google/callback'

const googleKeys = createRemoteJWKSet(new URL(GOOGLE_KEYS_URL), {
  timeoutDuration: GOOGLE_TIMEOUT_MS,
})

const tokenResponseSchema = z.object({ id_token: z.string() })
const tokenErrorSchema = z.object({ error: z.string() })

const googleClaimsSchema = z.object({
  sub: z.string().min(1),
  email: emailSchema,
  // Google documents this claim as a boolean and shows it as a string
  email_verified: z.union([z.boolean(), z.stringbool()]).default(false),
  given_name: z.string().nullable().default(null),
  picture: z.url().nullable().default(null),
})

export interface GoogleIdentity {
  googleId: string
  email: string
  isEmailVerified: boolean
  firstName: string | null
  pictureUrl: string | null
}

interface GoogleCredentials {
  clientId: string
  clientSecret: string
}

type GoogleOutcome<T> = T | { errorCode: ErrorCode }

export async function fetchGoogleIdentity(
  input: GoogleLoginRequestParsed,
): Promise<GoogleOutcome<GoogleIdentity>> {
  const credentials = findGoogleCredentials()
  if (credentials === null) return { errorCode: ErrorCode.NOT_FOUND }

  try {
    const exchange = await exchangeCode(input, credentials)
    if ('errorCode' in exchange) return exchange
    return await readIdentity(exchange.idToken, credentials.clientId)
  } catch (error: unknown) {
    logger.error({ event: GOOGLE_FAILURE_EVENT, errorName: readErrorName(error) })
    return { errorCode: ErrorCode.OAUTH_PROVIDER_UNAVAILABLE }
  }
}

function findGoogleCredentials(): GoogleCredentials | null {
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) return null
  return { clientId: env.GOOGLE_CLIENT_ID, clientSecret: env.GOOGLE_CLIENT_SECRET }
}

async function exchangeCode(
  input: GoogleLoginRequestParsed,
  credentials: GoogleCredentials,
): Promise<GoogleOutcome<{ idToken: string }>> {
  const response = await fetch(GOOGLE_TOKEN_URL, {
    method: HttpMethod.POST,
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code: input.code,
      code_verifier: input.codeVerifier,
      client_id: credentials.clientId,
      client_secret: credentials.clientSecret,
      redirect_uri: new URL(GOOGLE_CALLBACK_PATH, env.WEB_APP_URL).href,
    }),
    signal: AbortSignal.timeout(GOOGLE_TIMEOUT_MS),
  })
  const body: unknown = await response.json()
  if (response.ok) return { idToken: tokenResponseSchema.parse(body).id_token }
  return { errorCode: resolveExchangeError(response.status, tokenErrorSchema.parse(body).error) }
}

// Only a refused code is the visitor's: any other error (invalid_client, redirect_uri_mismatch…) is ours.
function resolveExchangeError(status: number, googleError: string): ErrorCode {
  if (googleError === REJECTED_CODE_ERROR) return ErrorCode.INVALID_OAUTH_CODE
  logger.error({ event: GOOGLE_FAILURE_EVENT, status, googleError })
  return ErrorCode.OAUTH_PROVIDER_UNAVAILABLE
}

async function readIdentity(idToken: string, clientId: string): Promise<GoogleIdentity> {
  const { payload } = await jwtVerify(idToken, googleKeys, {
    issuer: GOOGLE_ISSUERS,
    audience: clientId,
  })
  const claims = googleClaimsSchema.parse(payload)
  return {
    googleId: claims.sub,
    email: claims.email,
    isEmailVerified: claims.email_verified,
    firstName: claims.given_name,
    pictureUrl: claims.picture,
  }
}
