import type { Locale } from '@keimelion/sdk/enums'
import { EMAIL_CONTACT_ADDRESS } from '../../../shared/mail/mail.constants.js'
import {
  WebAppPages,
  buildWebAppPageUrl,
  privacyPolicyLink,
} from '../../../shared/mail/mail.links.js'
import { renderEmail } from '../../../shared/mail/shell/email-shell.js'
import type { RenderedEmail } from '../../../shared/mail/shell/email-shell.js'
import { EmailBannerThemes } from '../../../shared/mail/shell/email-shell.theme.js'

// What became of the password of the account when the provider was linked
export const LinkedPasswordStates = {
  KEPT: 'kept',
  REMOVED: 'removed',
  NONE: 'none',
} as const

export type LinkedPasswordState = (typeof LinkedPasswordStates)[keyof typeof LinkedPasswordStates]

export interface ProviderLinkedEmailInput {
  locale: Locale
  username: string | null
  providerName: string
  passwordState: LinkedPasswordState
}

interface ProviderLinkedCopy {
  subject: string
  preheader: string
  kicker: string
  title: string
  paragraphs: string[]
  cta: string
  ifNotYou: string
}

interface SharedCopy {
  highlight: string
  reason: string
}

const SHARED_COPY: Record<Locale, SharedCopy> = {
  fr: {
    highlight: "Ce n'était pas vous ?",
    reason:
      'Vous recevez cet e-mail car la façon de vous connecter à votre compte Keimêlion a changé.',
  },
  en: {
    highlight: "Wasn't it you?",
    reason:
      "You're receiving this email because the way you log in to your Keimêlion account changed.",
  },
}

const LINKED_COPY: Record<
  Locale,
  Record<LinkedPasswordState, (provider: string) => ProviderLinkedCopy>
> = {
  fr: {
    kept: (provider) => ({
      subject: `${provider} a été ajouté à votre compte`,
      preheader: "Votre mot de passe marche toujours : vous avez deux façons d'entrer.",
      kicker: 'bon à savoir',
      title: `${provider} a été ajouté à votre compte.`,
      paragraphs: [
        `Vous pouvez maintenant vous connecter à Keimêlion avec ${provider}. Votre mot de passe marche toujours : vous avez deux façons d'entrer.`,
      ],
      cta: 'Voir mes connexions',
      ifNotYou: `Déliez ${provider} dans votre profil et changez votre mot de passe. Puis écrivez-nous, on vous aide.`,
    }),
    removed: (provider) => ({
      subject: `${provider} a été ajouté, et votre ancien mot de passe retiré`,
      preheader: `Vos listes sont en sécurité. Connectez-vous maintenant avec ${provider}.`,
      kicker: 'pour vous protéger',
      title: `${provider} a été ajouté, et votre ancien mot de passe retiré.`,
      paragraphs: [
        "Cette adresse e-mail n'avait jamais été confirmée. On ne pouvait pas savoir qui avait choisi l'ancien mot de passe, alors on l'a retiré.",
        `Vos listes sont en sécurité. Connectez-vous avec ${provider}, et créez un nouveau mot de passe quand vous voulez.`,
      ],
      cta: 'Créer un mot de passe',
      ifNotYou: `Écrivez-nous à ${EMAIL_CONTACT_ADDRESS}, on regarde ça avec vous.`,
    }),
    none: (provider) => ({
      subject: `${provider} a été ajouté à votre compte`,
      preheader: `Vous pouvez maintenant vous connecter à Keimêlion avec ${provider}.`,
      kicker: 'bon à savoir',
      title: `${provider} a été ajouté à votre compte.`,
      paragraphs: [`Vous pouvez maintenant vous connecter à Keimêlion avec ${provider}.`],
      cta: 'Voir mes connexions',
      ifNotYou: `Écrivez-nous à ${EMAIL_CONTACT_ADDRESS}, on regarde ça avec vous.`,
    }),
  },
  en: {
    kept: (provider) => ({
      subject: `${provider} was added to your account`,
      preheader: 'Your password still works, so you have two ways in.',
      kicker: 'good to know',
      title: `${provider} was added to your account.`,
      paragraphs: [
        `You can now log in to Keimêlion with ${provider}. Your password still works, so you have two ways in.`,
      ],
      cta: 'See how I log in',
      ifNotYou: `Unlink ${provider} in your profile and change your password. Then write to us, we'll help.`,
    }),
    removed: (provider) => ({
      subject: `${provider} was added, and your old password was removed`,
      preheader: `Your lists are safe. Log in with ${provider} from now on.`,
      kicker: 'to protect you',
      title: `${provider} was added, and your old password was removed.`,
      paragraphs: [
        "This email address had never been confirmed. We couldn't be sure who chose the old password, so we removed it.",
        `Your lists are safe. Log in with ${provider}, and set a new password whenever you like.`,
      ],
      cta: 'Set a password',
      ifNotYou: `Write to us at ${EMAIL_CONTACT_ADDRESS} and we'll look into it with you.`,
    }),
    none: (provider) => ({
      subject: `${provider} was added to your account`,
      preheader: `You can now log in to Keimêlion with ${provider}.`,
      kicker: 'good to know',
      title: `${provider} was added to your account.`,
      paragraphs: [`You can now log in to Keimêlion with ${provider}.`],
      cta: 'See how I log in',
      ifNotYou: `Write to us at ${EMAIL_CONTACT_ADDRESS} and we'll look into it with you.`,
    }),
  },
}

export function buildProviderLinkedEmail(input: ProviderLinkedEmailInput): RenderedEmail {
  const copy = LINKED_COPY[input.locale][input.passwordState](input.providerName)
  const shared = SHARED_COPY[input.locale]
  return renderEmail({
    locale: input.locale,
    subject: copy.subject,
    preheader: copy.preheader,
    bannerTheme: EmailBannerThemes.ACCOUNT,
    kicker: copy.kicker,
    title: copy.title,
    recipientName: input.username,
    paragraphs: copy.paragraphs,
    action: { label: copy.cta, url: buildWebAppPageUrl(WebAppPages.PROFILE) },
    infoBox: { highlight: shared.highlight, text: copy.ifNotYou },
    closingNote: null,
    footerReason: shared.reason,
    footerLinks: [privacyPolicyLink(input.locale)],
  })
}
