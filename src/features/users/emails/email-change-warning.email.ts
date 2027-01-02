import type { Locale } from '@keimelion/sdk/enums'
import {
  WebAppPages,
  buildWebAppPageUrl,
  privacyPolicyLink,
} from '../../../shared/mail/mail.links.js'
import { renderEmail } from '../../../shared/mail/shell/email-shell.js'
import type { RenderedEmail } from '../../../shared/mail/shell/email-shell.js'
import { EmailBannerThemes } from '../../../shared/mail/shell/email-shell.theme.js'

export interface EmailChangeWarningEmailInput {
  locale: Locale
  username: string | null
}

interface EmailChangeWarningCopy {
  subject: string
  preheader: string
  kicker: string
  title: string
  body: string
  cta: string
  highlight: string
  explanation: string
  ignore: string
  reason: string
}

const EMAIL_CHANGE_WARNING_COPY: Record<Locale, EmailChangeWarningCopy> = {
  fr: {
    subject: "Un changement d'adresse e-mail a été demandé",
    preheader: "Si ce n'est pas vous, changez votre mot de passe tout de suite.",
    kicker: "c'est bien vous ?",
    title: "Quelqu'un veut changer l'adresse de votre compte.",
    body: "Une nouvelle adresse e-mail a été demandée pour votre compte Keimêlion, avec votre mot de passe. Elle remplacera celle-ci dès qu'elle sera confirmée.",
    cta: "Ce n'est pas moi",
    highlight: "Ce n'est pas vous ?",
    explanation:
      'Choisissez vite un nouveau mot de passe : la demande sera annulée et tous les appareils seront déconnectés.',
    ignore:
      "C'est bien vous ? Vous n'avez rien à faire ici : ouvrez le lien envoyé à votre nouvelle adresse.",
    reason: 'Vous recevez cet e-mail car cette adresse est celle de votre compte Keimêlion.',
  },
  en: {
    subject: 'An email address change was requested',
    preheader: "If this wasn't you, change your password right away.",
    kicker: 'was this you?',
    title: 'Someone wants to change the address of your account.',
    body: 'A new email address was requested for your Keimêlion account, using your password. It replaces this one as soon as it is confirmed.',
    cta: "This wasn't me",
    highlight: "This wasn't you?",
    explanation:
      'Choose a new password quickly: the request will be cancelled and every device signed out.',
    ignore: 'Was it you? There is nothing to do here: open the link sent to your new address.',
    reason: "You're receiving this email because this is the address of your Keimêlion account.",
  },
}

export function buildEmailChangeWarningEmail(input: EmailChangeWarningEmailInput): RenderedEmail {
  const copy = EMAIL_CHANGE_WARNING_COPY[input.locale]
  return renderEmail({
    locale: input.locale,
    subject: copy.subject,
    preheader: copy.preheader,
    bannerTheme: EmailBannerThemes.ACCOUNT,
    kicker: copy.kicker,
    title: copy.title,
    recipientName: input.username,
    paragraphs: [copy.body],
    action: { label: copy.cta, url: buildWebAppPageUrl(WebAppPages.FORGOT_PASSWORD) },
    infoBox: { highlight: copy.highlight, text: copy.explanation },
    closingNote: copy.ignore,
    footerReason: copy.reason,
    footerLinks: [privacyPolicyLink(input.locale)],
  })
}
