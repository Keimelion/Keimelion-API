import { createRemoteJWKSet, jwtVerify } from 'jose'
import { z } from 'zod'
import { ErrorCode, HttpMethod } from '@keimelion/sdk/enums'
import { emailSchema } from '@keimelion/sdk/schemas'
import { env } from '../../../../config/env.js'
import { logger } from '../../../../shared/utils/logger.js'
import type { AuthorizationGrant, ExternalIdentity, ProviderOutcome } from '../external.types.js'

const TOKEN_URL = 'https://oauth2.googleapis.com/token'
const KEYS_URL = 'https://www.googleapis.com/oauth2/v3/certs'
const ISSUERS = ['https://accounts.google.com', 'accounts.google.com']
const TIMEOUT_MS = 5000
const EXCHANGE_FAILURE_EVENT = 'auth_google_exchange_failed'
const REJECTED_CODE_ERROR = 'invalid_grant'

// Google serves a 96 px picture by default, too small for the profile page
const PICTURE_SIZE_SUFFIX = /=s\d+-c$/
const LARGE_PICTURE_SIZE_SUFFIX = '=s400-c'

const GMAIL_DOMAIN = '@gmail.com'

const signingKeys = createRemoteJWKSet(new URL(KEYS_URL), { timeoutDuration: TIMEOUT_MS })

const tokenResponseSchema = z.object({ id_token: z.string() })
const tokenErrorSchema = z.object({ error: z.string() })

const claimsSchema = z.object({
  sub: z.string().min(1),
  email: emailSchema,
  // Google documents this claim as a boolean and shows it as a string
  email_verified: z.union([z.boolean(), z.stringbool()]).default(false),
  // Google Workspace domain of the account
  hd: z.string().min(1).nullable().default(null),
  given_name: z.string().nullable().default(null),
  picture: z.url().nullable().default(null),
})

interface GoogleCredentials {
  clientId: string
  clientSecret: string
}

export async function fetchGoogleIdentity(
  grant: AuthorizationGrant,
): Promise<ProviderOutcome<ExternalIdentity>> {
  const credentials = findCredentials()
  if (credentials === null) return { errorCode: ErrorCode.NOT_FOUND }

  const exchange = await exchangeCode(grant, credentials)
  if ('errorCode' in exchange) return exchange
  return readIdentity(exchange.idToken, credentials.clientId)
}

function findCredentials(): GoogleCredentials | null {
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) return null
  return { clientId: env.GOOGLE_CLIENT_ID, clientSecret: env.GOOGLE_CLIENT_SECRET }
}

async function exchangeCode(
  grant: AuthorizationGrant,
  credentials: GoogleCredentials,
): Promise<ProviderOutcome<{ idToken: string }>> {
  const response = await fetch(TOKEN_URL, {
    method: HttpMethod.POST,
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code: grant.code,
      code_verifier: grant.codeVerifier,
      client_id: credentials.clientId,
      client_secret: credentials.clientSecret,
      redirect_uri: grant.redirectUri,
    }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  })
  const body: unknown = await response.json()
  if (response.ok) return { idToken: tokenResponseSchema.parse(body).id_token }
  return { errorCode: resolveExchangeError(response.status, tokenErrorSchema.parse(body).error) }
}

// Only a refused code is the visitor's: any other error (invalid_client, redirect_uri_mismatch…) is ours.
function resolveExchangeError(status: number, googleError: string): ErrorCode {
  if (googleError === REJECTED_CODE_ERROR) return ErrorCode.INVALID_OAUTH_CODE
  logger.error({ event: EXCHANGE_FAILURE_EVENT, status, googleError })
  return ErrorCode.OAUTH_PROVIDER_UNAVAILABLE
}

async function readIdentity(idToken: string, clientId: string): Promise<ExternalIdentity> {
  const { payload } = await jwtVerify(idToken, signingKeys, { issuer: ISSUERS, audience: clientId })
  const claims = claimsSchema.parse(payload)
  return {
    provider: 'google',
    providerAccountId: claims.sub,
    email: claims.email,
    isEmailVerified: claims.email_verified,
    isEmailAuthoritative: isGoogleMailbox(claims),
    firstName: claims.given_name,
    pictureUrl: claims.picture?.replace(PICTURE_SIZE_SUFFIX, LARGE_PICTURE_SIZE_SUFFIX) ?? null,
  }
}

// Any address can open a Google account (Outlook, Free…): Google only runs the Gmail and Workspace ones.
// https://developers.google.com/identity/gsi/web/guides/verify-google-id-token
function isGoogleMailbox({
  email,
  email_verified: isVerified,
  hd: workspaceDomain,
}: z.output<typeof claimsSchema>): boolean {
  return isVerified && (email.endsWith(GMAIL_DOMAIN) || workspaceDomain !== null)
}
