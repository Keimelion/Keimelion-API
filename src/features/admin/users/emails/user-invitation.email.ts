import type { Locale } from '@keimelion/sdk/enums'
import { EMAIL_CONTACT_ADDRESS } from '../../../../shared/mail/mail.constants.js'
import { formatQuantity } from '../../../../shared/mail/mail.format.js'
import {
  WebAppPaths,
  buildWebAppTokenUrl,
  privacyPolicyLink,
} from '../../../../shared/mail/mail.links.js'
import { renderEmail } from '../../../../shared/mail/shell/email-shell.js'
import type { EmailTextRun, RenderedEmail } from '../../../../shared/mail/shell/email-shell.js'
import { EmailBannerThemes } from '../../../../shared/mail/shell/email-shell.theme.js'

export interface UserInvitationEmailInput {
  locale: Locale
  username: string | null
  email: string
  setPasswordToken: string
  validityHours: number
}

interface UserInvitationCopy {
  subject: string
  preheader: string
  kicker: string
  title: string
  body: (email: string) => EmailTextRun[]
  cta: string
  validity: (hours: number) => string
  singleUse: string
  ignore: string
  reason: string
}

const USER_INVITATION_COPY: Record<Locale, UserInvitationCopy> = {
  fr: {
    subject: 'Votre compte Keimêlion est prêt',
    preheader: 'Définissez votre mot de passe pour activer votre compte.',
    kicker: 'bienvenue',
    title: 'Votre compte Keimêlion est prêt.',
    body: (email) => [
      "Un administrateur de Keimêlion vous a créé un compte avec l'adresse ",
      { strong: email },
      ". Définissez votre mot de passe pour l'activer.",
    ],
    cta: 'Définir mon mot de passe',
    validity: (hours) => `Ce lien est valable ${formatQuantity(hours, 'heure', 'heures')}`,
    singleUse:
      "et ne fonctionne qu'une seule fois. Choisissez un mot de passe que vous n'utilisez nulle part ailleurs.",
    ignore: `Vous ne vous attendiez pas à cet e-mail ? N'utilisez pas le lien et prévenez-nous à ${EMAIL_CONTACT_ADDRESS}.`,
    reason:
      'Vous recevez cet e-mail car un administrateur de Keimêlion a créé un compte avec cette adresse.',
  },
  en: {
    subject: 'Your Keimêlion account is ready',
    preheader: 'Set your password to activate your account.',
    kicker: 'welcome',
    title: 'Your Keimêlion account is ready.',
    body: (email) => [
      'A Keimêlion administrator created an account for you with the address ',
      { strong: email },
      '. Set your password to activate it.',
    ],
    cta: 'Set my password',
    validity: (hours) => `This link is valid for ${formatQuantity(hours, 'hour', 'hours')}`,
    singleUse: "and can only be used once. Choose a password you don't use anywhere else.",
    ignore: `Weren't expecting this email? Don't use the link and let us know at ${EMAIL_CONTACT_ADDRESS}.`,
    reason:
      "You're receiving this email because a Keimêlion administrator created an account with this address.",
  },
}

export function buildUserInvitationEmail(input: UserInvitationEmailInput): RenderedEmail {
  const copy = USER_INVITATION_COPY[input.locale]
  return renderEmail({
    locale: input.locale,
    subject: copy.subject,
    preheader: copy.preheader,
    bannerTheme: EmailBannerThemes.ACCOUNT,
    kicker: copy.kicker,
    title: copy.title,
    recipientName: input.username,
    paragraphs: [copy.body(input.email)],
    action: {
      label: copy.cta,
      url: buildWebAppTokenUrl(WebAppPaths.RESET_PASSWORD, input.setPasswordToken),
    },
    infoBox: { highlight: copy.validity(input.validityHours), text: copy.singleUse },
    closingNote: copy.ignore,
    footerReason: copy.reason,
    footerLinks: [privacyPolicyLink(input.locale)],
  })
}
