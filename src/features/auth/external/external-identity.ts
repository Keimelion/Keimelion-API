import { ErrorCode } from '@keimelion/sdk/enums'
import type { ExternalProvider } from '@keimelion/sdk/enums'
import type { ExternalGrantParsed } from '@keimelion/sdk/schemas'
import { env } from '../../../config/env.js'
import { readErrorName } from '../../../shared/utils/error.js'
import { logger } from '../../../shared/utils/logger.js'
import type { FetchExternalIdentity, ExternalIdentity, ProviderOutcome } from './external.types.js'
import { fetchGoogleIdentity } from './providers/google.js'

const PROVIDER_FAILURE_EVENT = 'auth_external_provider_unavailable'

const IDENTITY_FETCHERS: Record<ExternalProvider, FetchExternalIdentity> = {
  google: fetchGoogleIdentity,
}

export async function fetchExternalIdentity(
  provider: ExternalProvider,
  { code, codeVerifier }: ExternalGrantParsed,
): Promise<ProviderOutcome<ExternalIdentity>> {
  try {
    const redirectUri = buildRedirectUri(provider)
    return await IDENTITY_FETCHERS[provider]({ code, codeVerifier, redirectUri })
  } catch (error: unknown) {
    logger.error({ event: PROVIDER_FAILURE_EVENT, provider, errorName: readErrorName(error) })
    return { errorCode: ErrorCode.OAUTH_PROVIDER_UNAVAILABLE }
  }
}

// Page of the web app the provider sends the visitor back to, authorized in the provider's console.
function buildRedirectUri(provider: ExternalProvider): string {
  return new URL(`/auth/${provider}/callback`, env.WEB_APP_URL).href
}
