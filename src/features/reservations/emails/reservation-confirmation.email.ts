import type { Locale } from '@keimelion/sdk/enums'
import {
  WebAppPages,
  buildItemSourceClickUrl,
  buildManageReservationUrl,
  buildWebAppPageUrl,
  privacyPolicyLink,
} from '../../../shared/mail/mail.links.js'
import { renderEmail } from '../../../shared/mail/shell/email-shell.js'
import type {
  EmailLinkText,
  EmailParagraph,
  EmailTextRun,
  RenderedEmail,
} from '../../../shared/mail/shell/email-shell.js'
import { EmailBannerThemes } from '../../../shared/mail/shell/email-shell.theme.js'

export interface ReservationConfirmationEmailInput {
  locale: Locale
  reserverName: string
  giftName: string
  listTitle: string
  reservationId: string
  reservationToken: string
  itemSourceId: string | null
}

interface ReservationConfirmationCopy {
  subject: (giftName: string) => string
  preheader: string
  kicker: string
  title: (reserverName: string) => string
  body: (giftName: string, listTitle: string) => EmailTextRun[]
  shopLink: string
  shop: (link: EmailLinkText) => EmailTextRun[]
  cta: string
  keepHighlight: string
  keepText: string
  signupLink: string
  signup: (link: EmailLinkText) => EmailTextRun[]
  reason: string
}

// Provisional copy from the Emails-Reservation board, final wording to be validated
const RESERVATION_CONFIRMATION_COPY: Record<Locale, ReservationConfirmationCopy> = {
  fr: {
    subject: (giftName) => `C'est réservé : ${giftName}`,
    preheader: 'Votre lien pour modifier ou annuler la réservation est dans cet e-mail.',
    kicker: 'cadeau réservé !',
    title: (reserverName) => `Merci ${reserverName}, c'est réservé.`,
    body: (giftName, listTitle) => [
      'Vous avez réservé ',
      { strong: giftName },
      ' sur la liste « ',
      { strong: listTitle },
      " ». Il est mis de côté pour vous : personne d'autre ne pourra le réserver.",
    ],
    shopLink: 'le voir en boutique',
    shop: (link) => ['Achetez-le où vous voulez, ou ', link, '.'],
    cta: 'Gérer ma réservation',
    keepHighlight: 'Gardez cet e-mail.',
    keepText:
      "Ce lien personnel est le seul moyen de modifier ou d'annuler votre réservation : ne le partagez pas.",
    signupLink: 'Créez un compte gratuit',
    signup: (link) => [
      'Envie de retrouver toutes vos réservations au même endroit ? ',
      link,
      ", si vous le souhaitez : ce n'est jamais obligatoire pour réserver.",
    ],
    reason:
      "Vous recevez cet e-mail car vous avez laissé votre adresse en réservant un cadeau sur Keimêlion. Elle ne sert qu'à cette réservation, et notre politique de confidentialité indique combien de temps nous la conservons.",
  },
  en: {
    subject: (giftName) => `It's reserved: ${giftName}`,
    preheader: 'Your link to change or cancel the reservation is in this email.',
    kicker: 'gift reserved!',
    title: (reserverName) => `Thanks ${reserverName}, it's reserved.`,
    body: (giftName, listTitle) => [
      'You reserved ',
      { strong: giftName },
      ' on the list “',
      { strong: listTitle },
      '”. It is set aside for you: nobody else can reserve it.',
    ],
    shopLink: 'see it in the shop',
    shop: (link) => ['Buy it wherever you like, or ', link, '.'],
    cta: 'Manage my reservation',
    keepHighlight: 'Keep this email.',
    keepText:
      "This personal link is the only way to change or cancel your reservation: don't share it.",
    signupLink: 'Create a free account',
    signup: (link) => [
      'Want all your reservations in one place? ',
      link,
      ' if you like: you never need one to reserve.',
    ],
    reason:
      "You're receiving this email because you left your address when reserving a gift on Keimêlion. It's only used for this reservation, and our privacy policy explains how long we keep it.",
  },
}

export function buildReservationConfirmationEmail(
  input: ReservationConfirmationEmailInput,
): RenderedEmail {
  const copy = RESERVATION_CONFIRMATION_COPY[input.locale]
  return renderEmail({
    locale: input.locale,
    subject: copy.subject(input.giftName),
    preheader: copy.preheader,
    bannerTheme: EmailBannerThemes.RESERVATION,
    kicker: copy.kicker,
    title: copy.title(input.reserverName),
    paragraphs: buildParagraphs(input, copy),
    action: {
      label: copy.cta,
      url: buildManageReservationUrl(input.reservationId, input.reservationToken),
    },
    infoBox: { highlight: copy.keepHighlight, text: copy.keepText },
    closingNote: copy.signup({
      link: { label: copy.signupLink, url: buildWebAppPageUrl(WebAppPages.SIGNUP) },
    }),
    footerReason: copy.reason,
    footerLinks: [privacyPolicyLink(input.locale)],
  })
}

// The shop paragraph only exists when the gift has a shop link to go through the click route
function buildParagraphs(
  input: ReservationConfirmationEmailInput,
  copy: ReservationConfirmationCopy,
): EmailParagraph[] {
  const body = copy.body(input.giftName, input.listTitle)
  if (input.itemSourceId === null) return [body]

  const shopUrl = buildItemSourceClickUrl(input.itemSourceId)
  return [body, copy.shop({ link: { label: copy.shopLink, url: shopUrl } })]
}
