import type { ErrorCode, ExternalProvider } from '@keimelion/sdk/enums'
import type { ExternalLoginRequestParsed } from '@keimelion/sdk/schemas'

export interface ExternalIdentity {
  provider: ExternalProvider
  providerAccountId: string
  email: string
  isEmailVerified: boolean
  firstName: string | null
  pictureUrl: string | null
}

export interface AuthorizationGrant extends ExternalLoginRequestParsed {
  redirectUri: string
}

export type ProviderOutcome<T> = T | { errorCode: ErrorCode }

// Everything specific to a provider sits behind its function, which trades a code for an identity. It
// answers NOT_FOUND without credentials and INVALID_OAUTH_CODE for a refused code, and throws on anything
// it did not expect: an outage, an unreadable answer, a token it cannot trust.
export type FetchExternalIdentity = (
  grant: AuthorizationGrant,
) => Promise<ProviderOutcome<ExternalIdentity>>
