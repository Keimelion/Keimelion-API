import type { Locale } from '@keimelion/sdk/enums'
import { buildPublicListUrl, privacyPolicyLink } from '../../../shared/mail/mail.links.js'
import { renderEmail } from '../../../shared/mail/shell/email-shell.js'
import type { EmailTextRun, RenderedEmail } from '../../../shared/mail/shell/email-shell.js'
import { EmailBannerThemes } from '../../../shared/mail/shell/email-shell.theme.js'

export interface ReservationCancellationEmailInput {
  locale: Locale
  giftName: string
  listTitle: string
  listSlug: string
}

interface ReservationCancellationCopy {
  subject: (giftName: string) => string
  preheader: string
  kicker: string
  title: string
  body: (giftName: string, listTitle: string) => EmailTextRun[]
  cta: string
  erased: string
  reason: string
}

// Provisional copy from the Emails-Reservation board, final wording to be validated
const RESERVATION_CANCELLATION_COPY: Record<Locale, ReservationCancellationCopy> = {
  fr: {
    subject: (giftName) => `Réservation annulée : ${giftName}`,
    preheader: 'Le cadeau est de nouveau disponible pour les autres invités.',
    kicker: "c'est noté !",
    title: 'Votre réservation est annulée.',
    body: (giftName, listTitle) => [
      'Vous avez annulé votre réservation de ',
      { strong: giftName },
      ' sur la liste « ',
      { strong: listTitle },
      ' ». Le cadeau est de nouveau disponible pour les autres invités.',
    ],
    cta: 'Revoir la liste',
    erased:
      "Votre adresse a été effacée avec la réservation : vous ne recevrez plus d'e-mail à son sujet.",
    reason:
      'Vous recevez cet e-mail car vous avez laissé votre adresse en réservant un cadeau sur Keimêlion.',
  },
  en: {
    subject: (giftName) => `Reservation cancelled: ${giftName}`,
    preheader: 'The gift is available again for the other guests.',
    kicker: 'noted!',
    title: 'Your reservation is cancelled.',
    body: (giftName, listTitle) => [
      'You cancelled your reservation of ',
      { strong: giftName },
      ' on the list “',
      { strong: listTitle },
      '”. The gift is available again for the other guests.',
    ],
    cta: 'See the list again',
    erased:
      "Your address was deleted with the reservation: you won't receive any more emails about it.",
    reason:
      "You're receiving this email because you left your address when reserving a gift on Keimêlion.",
  },
}

export function buildReservationCancellationEmail(
  input: ReservationCancellationEmailInput,
): RenderedEmail {
  const copy = RESERVATION_CANCELLATION_COPY[input.locale]
  return renderEmail({
    locale: input.locale,
    subject: copy.subject(input.giftName),
    preheader: copy.preheader,
    bannerTheme: EmailBannerThemes.RESERVATION,
    kicker: copy.kicker,
    title: copy.title,
    recipientName: null,
    paragraphs: [copy.body(input.giftName, input.listTitle)],
    action: { label: copy.cta, url: buildPublicListUrl(input.listSlug) },
    infoBox: null,
    closingNote: copy.erased,
    footerReason: copy.reason,
    footerLinks: [privacyPolicyLink(input.locale)],
  })
}
