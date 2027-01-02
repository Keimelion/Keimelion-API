import type { Locale } from '@keimelion/sdk/enums'
import { formatQuantity } from '../../../shared/mail/mail.format.js'
import {
  WebAppPages,
  buildOwnerListUrl,
  buildWebAppPageUrl,
  privacyPolicyLink,
} from '../../../shared/mail/mail.links.js'
import { renderEmail } from '../../../shared/mail/shell/email-shell.js'
import type { EmailTextRun, RenderedEmail } from '../../../shared/mail/shell/email-shell.js'
import { EmailBannerThemes } from '../../../shared/mail/shell/email-shell.theme.js'

// Privacy by design: the digest carries a count only, never which gift nor who reserved it
export interface ReservationDigestEmailInput {
  locale: Locale
  listId: string
  listTitle: string
  reservationCount: number
}

interface ReservationDigestCopy {
  subject: (reservations: string, listTitle: string) => string
  preheader: string
  kicker: string
  title: (reservations: string) => string
  body: (listTitle: string) => EmailTextRun[]
  reservations: (count: number) => string
  cta: string
  groupedHighlight: string
  groupedText: string
  reason: string
  preferencesLink: string
}

// Provisional copy from the Emails-Reservation board, final wording to be validated
const RESERVATION_DIGEST_COPY: Record<Locale, ReservationDigestCopy> = {
  fr: {
    subject: (reservations, listTitle) => `${reservations} sur « ${listTitle} »`,
    preheader: 'Pour garder la surprise, on ne vous dit ni quoi, ni qui.',
    kicker: 'ça se remplit !',
    title: (reservations) => `${reservations} sur votre liste.`,
    body: (listTitle) => [
      'Il y a du nouveau sur la liste « ',
      { strong: listTitle },
      ' » depuis notre dernier message. Pour garder la surprise, nous ne vous disons jamais quels cadeaux ont été réservés, ni par qui.',
    ],
    reservations: (count) =>
      formatQuantity(count, 'nouvelle réservation', 'nouvelles réservations'),
    cta: 'Voir ma liste',
    groupedHighlight: 'Un e-mail par jour au plus.',
    groupedText: 'Les nouvelles réservations sont regroupées, liste par liste.',
    reason:
      'Vous recevez cet e-mail car vous avez activé « Un cadeau a été réservé sur mes listes » dans votre profil.',
    preferencesLink: 'Gérer mes e-mails',
  },
  en: {
    subject: (reservations, listTitle) => `${reservations} on “${listTitle}”`,
    preheader: "To keep the surprise, we don't tell you what or who.",
    kicker: "it's filling up!",
    title: (reservations) => `${reservations} on your list.`,
    body: (listTitle) => [
      "There's news on the list “",
      { strong: listTitle },
      '” since our last email. To keep the surprise, we never tell you which gifts were reserved, or by whom.',
    ],
    reservations: (count) => formatQuantity(count, 'new reservation', 'new reservations'),
    cta: 'See my list',
    groupedHighlight: 'One email a day at most.',
    groupedText: 'New reservations are grouped, list by list.',
    reason:
      "You're receiving this email because you turned on “A gift was reserved on my lists” in your profile.",
    preferencesLink: 'Manage my emails',
  },
}

export function buildReservationDigestEmail(input: ReservationDigestEmailInput): RenderedEmail {
  const copy = RESERVATION_DIGEST_COPY[input.locale]
  const reservations = copy.reservations(input.reservationCount)
  return renderEmail({
    locale: input.locale,
    subject: copy.subject(reservations, input.listTitle),
    preheader: copy.preheader,
    bannerTheme: EmailBannerThemes.RESERVATION,
    kicker: copy.kicker,
    title: copy.title(reservations),
    recipientName: null,
    paragraphs: [copy.body(input.listTitle)],
    action: { label: copy.cta, url: buildOwnerListUrl(input.listId) },
    infoBox: { highlight: copy.groupedHighlight, text: copy.groupedText },
    closingNote: null,
    footerReason: copy.reason,
    footerLinks: [
      privacyPolicyLink(input.locale),
      { label: copy.preferencesLink, url: buildWebAppPageUrl(WebAppPages.EMAIL_PREFERENCES) },
    ],
  })
}
