import type { ExternalProvider, Locale } from '@keimelion/sdk/enums'
import { sendMailInBackground } from '../../shared/mail/mail.background.js'
import { EXTERNAL_PROVIDER_NAMES } from '../../shared/mail/mail.provider-names.js'
import { buildProviderLinkedEmail } from './emails/provider-linked.email.js'
import type { LinkedPasswordState } from './emails/provider-linked.email.js'
import { buildProviderUnlinkedEmail } from './emails/provider-unlinked.email.js'

const LINKED_EMAIL_FAILED_EVENT = 'users_provider_linked_email_failed'
const UNLINKED_EMAIL_FAILED_EVENT = 'users_provider_unlinked_email_failed'

interface SignInEmailInput {
  email: string
  username: string | null
  provider: ExternalProvider
  locale: Locale
}

interface ProviderLinkedEmailInput extends SignInEmailInput {
  passwordState: LinkedPasswordState
}

export function sendProviderLinkedEmail({
  email,
  username,
  provider,
  passwordState,
  locale,
}: ProviderLinkedEmailInput): void {
  sendMailInBackground(LINKED_EMAIL_FAILED_EVENT, () => ({
    to: email,
    ...buildProviderLinkedEmail({
      locale,
      username,
      providerName: EXTERNAL_PROVIDER_NAMES[provider],
      passwordState,
    }),
  }))
}

export function sendProviderUnlinkedEmail({
  email,
  username,
  provider,
  locale,
}: SignInEmailInput): void {
  sendMailInBackground(UNLINKED_EMAIL_FAILED_EVENT, () => ({
    to: email,
    ...buildProviderUnlinkedEmail({
      locale,
      username,
      providerName: EXTERNAL_PROVIDER_NAMES[provider],
    }),
  }))
}
