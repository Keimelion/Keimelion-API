import type { Locale } from '@keimelion/sdk/enums'
import { sendMailInBackground } from '../../shared/mail/mail.background.js'
import { EMAIL_DEFAULT_LOCALE } from '../../shared/mail/mail.locale.js'
import { resolveListItemName } from '../../shared/types/item.js'
import { findListItemForReservationEmail } from './reservations.repository.js'
import type { ReservationEmailListItemRow } from './reservations.repository.js'
import { buildReservationCancellationEmail } from './emails/reservation-cancellation.email.js'
import { buildReservationConfirmationEmail } from './emails/reservation-confirmation.email.js'
import type { Reservation } from '../../db/entities/reservations/reservations.schema.js'

const RESERVATION_CONFIRMATION_EMAIL_FAILED_EVENT = 'reservation_confirmation_email_failed'
const RESERVATION_CANCELLATION_EMAIL_FAILED_EVENT = 'reservation_cancellation_email_failed'

export interface ReservationConfirmationDelivery {
  reservationId: string
  listItemId: string
  reserverName: string
  reserverEmail: string | null
  reservationToken: string
  locale: Locale
}

// Compliance: the database only keeps a hash of the reservation token, so the plaintext token
// lives in this background job only and is never persisted.
export function sendReservationConfirmationEmail(delivery: ReservationConfirmationDelivery): void {
  const { reserverEmail } = delivery
  if (reserverEmail === null) return

  sendMailInBackground(RESERVATION_CONFIRMATION_EMAIL_FAILED_EVENT, async () => {
    const listItem = await findListItemForReservationEmail(delivery.listItemId)
    if (!listItem) return null

    return {
      to: reserverEmail,
      ...buildReservationConfirmationEmail({
        locale: delivery.locale,
        reserverName: delivery.reserverName,
        giftName: resolveListItemName(listItem),
        listTitle: listItem.list.title,
        reservationId: delivery.reservationId,
        reservationToken: delivery.reservationToken,
        shopUrl: resolveShopUrl(listItem),
      }),
    }
  })
}

// Sent in the language the guest used when reserving; rows reserved before it was stored fall
// back to the default email locale.
export function sendReservationCancellationEmail(reservation: Reservation): void {
  const { reserverEmail } = reservation
  if (reserverEmail === null) return

  sendMailInBackground(RESERVATION_CANCELLATION_EMAIL_FAILED_EVENT, async () => {
    const listItem = await findListItemForReservationEmail(reservation.listItemId)
    if (!listItem) return null

    return {
      to: reserverEmail,
      ...buildReservationCancellationEmail({
        locale: reservation.reserverLocale ?? EMAIL_DEFAULT_LOCALE,
        giftName: resolveListItemName(listItem),
        listTitle: listItem.list.title,
        listSlug: listItem.list.slug,
      }),
    }
  })
}

// The owner's own link wins over the catalog source; a source's affiliate link replaces its raw URL
function resolveShopUrl(listItem: ReservationEmailListItemRow): string | null {
  if (listItem.customUrl !== null) return listItem.customUrl
  const source = listItem.item.sources[0]
  if (!source) return null
  return source.affiliateUrl ?? source.sourceUrl
}
