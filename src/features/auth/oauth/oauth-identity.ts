import { ErrorCode } from '@keimelion/sdk/enums'
import type { OauthProvider } from '@keimelion/sdk/enums'
import type { OauthLoginRequestParsed } from '@keimelion/sdk/schemas'
import { env } from '../../../config/env.js'
import { readErrorName } from '../../../shared/utils/error.js'
import { logger } from '../../../shared/utils/logger.js'
import type { FetchOauthIdentity, OauthIdentity, OauthOutcome } from './oauth.types.js'
import { fetchGoogleIdentity } from './providers/google.js'

const PROVIDER_FAILURE_EVENT = 'auth_oauth_provider_unavailable'

const IDENTITY_FETCHERS: Record<OauthProvider, FetchOauthIdentity> = {
  google: fetchGoogleIdentity,
}

export async function fetchOauthIdentity(
  provider: OauthProvider,
  input: OauthLoginRequestParsed,
): Promise<OauthOutcome<OauthIdentity>> {
  try {
    return await IDENTITY_FETCHERS[provider]({ ...input, redirectUri: buildRedirectUri(provider) })
  } catch (error: unknown) {
    logger.error({ event: PROVIDER_FAILURE_EVENT, provider, errorName: readErrorName(error) })
    return { errorCode: ErrorCode.OAUTH_PROVIDER_UNAVAILABLE }
  }
}

// Page of the web app the provider sends the visitor back to, authorized in the provider's console.
function buildRedirectUri(provider: OauthProvider): string {
  return new URL(`/auth/${provider}/callback`, env.WEB_APP_URL).href
}
