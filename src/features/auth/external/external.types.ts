import type { ErrorCode, ExternalProvider } from '@keimelion/sdk/enums'
import type { ExternalGrantParsed } from '@keimelion/sdk/schemas'

// email: null when the provider gives none.
// isEmailAuthoritative: the provider is the one that runs this mailbox, so holding the external account
// proves who owns the address today. Only then is an existing account linked by its email. A provider
// that merely checked the address once answers false.
export interface ExternalIdentity {
  provider: ExternalProvider
  providerAccountId: string
  email: string | null
  isEmailVerified: boolean
  isEmailAuthoritative: boolean
  firstName: string | null
  pictureUrl: string | null
}

export interface AuthorizationGrant extends ExternalGrantParsed {
  redirectUri: string
}

export type ProviderOutcome<T> = T | { errorCode: ErrorCode }

// Everything specific to a provider sits behind its function, which trades a code for an identity. It
// answers NOT_FOUND without credentials and INVALID_OAUTH_CODE for a refused code, and throws on anything
// it did not expect: an outage, an unreadable answer, a token it cannot trust.
export type FetchExternalIdentity = (
  grant: AuthorizationGrant,
) => Promise<ProviderOutcome<ExternalIdentity>>
