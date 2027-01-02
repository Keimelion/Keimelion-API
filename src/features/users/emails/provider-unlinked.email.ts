import type { Locale } from '@keimelion/sdk/enums'
import {
  WebAppPages,
  buildWebAppPageUrl,
  privacyPolicyLink,
} from '../../../shared/mail/mail.links.js'
import { renderEmail } from '../../../shared/mail/shell/email-shell.js'
import type { RenderedEmail } from '../../../shared/mail/shell/email-shell.js'
import { EmailBannerThemes } from '../../../shared/mail/shell/email-shell.theme.js'

export interface ProviderUnlinkedEmailInput {
  locale: Locale
  username: string | null
  providerName: string
}

interface ProviderUnlinkedCopy {
  title: (provider: string) => string
  preheader: string
  kicker: string
  body: string
  cta: string
  highlight: string
  ifNotYou: string
  reason: string
}

const PROVIDER_UNLINKED_COPY: Record<Locale, ProviderUnlinkedCopy> = {
  fr: {
    title: (provider) => `${provider} a été retiré de votre compte`,
    preheader: 'Connectez-vous maintenant avec votre e-mail et votre mot de passe.',
    kicker: "c'est fait",
    body: "À partir de maintenant, connectez-vous avec votre e-mail et votre mot de passe. Vos listes n'ont pas changé.",
    cta: 'Voir mes connexions',
    highlight: "Ce n'était pas vous ?",
    ifNotYou:
      'Changez tout de suite votre mot de passe, puis écrivez-nous. On vous aide à tout remettre en ordre.',
    reason:
      'Vous recevez cet e-mail car la façon de vous connecter à votre compte Keimêlion a changé.',
  },
  en: {
    title: (provider) => `${provider} was removed from your account`,
    preheader: 'From now on, log in with your email and your password.',
    kicker: "it's done",
    body: "From now on, log in with your email and your password. Your lists haven't changed.",
    cta: 'See how I log in',
    highlight: "Wasn't it you?",
    ifNotYou:
      "Change your password right away, then write to us. We'll help you get everything back in order.",
    reason:
      "You're receiving this email because the way you log in to your Keimêlion account changed.",
  },
}

export function buildProviderUnlinkedEmail(input: ProviderUnlinkedEmailInput): RenderedEmail {
  const copy = PROVIDER_UNLINKED_COPY[input.locale]
  const subject = copy.title(input.providerName)
  return renderEmail({
    locale: input.locale,
    subject,
    preheader: copy.preheader,
    bannerTheme: EmailBannerThemes.ACCOUNT,
    kicker: copy.kicker,
    title: `${subject}.`,
    recipientName: input.username,
    paragraphs: [copy.body],
    action: { label: copy.cta, url: buildWebAppPageUrl(WebAppPages.PROFILE) },
    infoBox: { highlight: copy.highlight, text: copy.ifNotYou },
    closingNote: null,
    footerReason: copy.reason,
    footerLinks: [privacyPolicyLink(input.locale)],
  })
}
