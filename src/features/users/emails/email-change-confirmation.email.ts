import type { Locale } from '@keimelion/sdk/enums'
import { formatQuantity } from '../../../shared/mail/mail.format.js'
import {
  WebAppPaths,
  buildWebAppTokenUrl,
  privacyPolicyLink,
} from '../../../shared/mail/mail.links.js'
import { renderEmail } from '../../../shared/mail/shell/email-shell.js'
import type { RenderedEmail } from '../../../shared/mail/shell/email-shell.js'
import { EmailBannerThemes } from '../../../shared/mail/shell/email-shell.theme.js'

export interface EmailChangeConfirmationEmailInput {
  locale: Locale
  username: string | null
  emailChangeToken: string
  validityHours: number
}

interface EmailChangeConfirmationCopy {
  subject: string
  preheader: string
  kicker: string
  title: string
  body: string
  cta: string
  validity: (hours: number) => string
  next: string
  ignore: string
  reason: string
}

const EMAIL_CHANGE_CONFIRMATION_COPY: Record<Locale, EmailChangeConfirmationCopy> = {
  fr: {
    subject: 'Confirmez votre nouvelle adresse e-mail',
    preheader: "Encore une étape pour changer l'adresse de votre compte Keimêlion.",
    kicker: 'nouvelle adresse',
    title: 'Confirmez votre nouvelle adresse.',
    body: "Vous avez demandé à utiliser cette adresse e-mail pour votre compte Keimêlion. Une fois confirmée, elle remplacera l'ancienne et vous devrez vous reconnecter sur tous vos appareils.",
    cta: 'Confirmer ma nouvelle adresse',
    validity: (hours) => `Ce lien est valable ${formatQuantity(hours, 'heure', 'heures')}.`,
    next: "D'ici là, votre adresse actuelle reste active. Passé ce délai, vous pourrez refaire une demande depuis votre profil.",
    ignore:
      "Vous n'êtes pas à l'origine de cette demande ? Ignorez simplement cet e-mail : sans confirmation, rien ne changera.",
    reason:
      "Vous recevez cet e-mail car cette adresse a été indiquée comme nouvelle adresse d'un compte Keimêlion.",
  },
  en: {
    subject: 'Confirm your new email address',
    preheader: 'One more step to change the address of your Keimêlion account.',
    kicker: 'new address',
    title: 'Confirm your new address.',
    body: 'You asked to use this email address for your Keimêlion account. Once confirmed, it replaces the old one and you will need to log in again on all your devices.',
    cta: 'Confirm my new address',
    validity: (hours) => `This link is valid for ${formatQuantity(hours, 'hour', 'hours')}.`,
    next: 'Until then, your current address stays active. After that, you can make a new request from your profile.',
    ignore: "Didn't request this? Just ignore this email: without confirmation, nothing changes.",
    reason:
      "You're receiving this email because this address was entered as the new address of a Keimêlion account.",
  },
}

export function buildEmailChangeConfirmationEmail(
  input: EmailChangeConfirmationEmailInput,
): RenderedEmail {
  const copy = EMAIL_CHANGE_CONFIRMATION_COPY[input.locale]
  return renderEmail({
    locale: input.locale,
    subject: copy.subject,
    preheader: copy.preheader,
    bannerTheme: EmailBannerThemes.ACCOUNT,
    kicker: copy.kicker,
    title: copy.title,
    recipientName: input.username,
    paragraphs: [copy.body],
    action: {
      label: copy.cta,
      url: buildWebAppTokenUrl(WebAppPaths.CONFIRM_EMAIL_CHANGE, input.emailChangeToken),
    },
    infoBox: { highlight: copy.validity(input.validityHours), text: copy.next },
    closingNote: copy.ignore,
    footerReason: copy.reason,
    footerLinks: [privacyPolicyLink(input.locale)],
  })
}
