import type { ErrorCode, OauthProvider } from '@keimelion/sdk/enums'
import type { OauthLoginRequestParsed } from '@keimelion/sdk/schemas'

export interface OauthIdentity {
  provider: OauthProvider
  providerAccountId: string
  email: string
  isEmailVerified: boolean
  firstName: string | null
  pictureUrl: string | null
}

export interface OauthGrant extends OauthLoginRequestParsed {
  redirectUri: string
}

export type OauthOutcome<T> = T | { errorCode: ErrorCode }

// Everything specific to a provider sits behind its function, which trades a code for an identity. It
// answers NOT_FOUND without credentials and INVALID_OAUTH_CODE for a refused code, and throws on anything
// it did not expect: an outage, an unreadable answer, a token it cannot trust.
export type FetchOauthIdentity = (grant: OauthGrant) => Promise<OauthOutcome<OauthIdentity>>
