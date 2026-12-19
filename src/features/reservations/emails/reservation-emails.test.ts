import { describe, expect, it } from 'vitest'
import { buildReservationCancellationEmail } from './reservation-cancellation.email.js'
import { buildReservationConfirmationEmail } from './reservation-confirmation.email.js'
import { buildReservationDigestEmail } from './reservation-digest.email.js'

const WEB_APP_URL = 'https://app.keimelion.test'
const RESERVATION_ID = '00000000-0000-4000-8000-000000000201'
const RESERVATION_TOKEN = 'rsv_testReservationTokenForTheEmailBuilder000000'
const SHOP_URL = 'https://shop.example.com/service-a-the'
const LIST_ID = '00000000-0000-4000-8000-000000000200'

const confirmationInput = {
  locale: 'fr' as const,
  reserverName: 'Marie',
  giftName: 'Service à thé',
  listTitle: 'Le mariage de Léa & Axel',
  reservationId: RESERVATION_ID,
  reservationToken: RESERVATION_TOKEN,
  shopUrl: SHOP_URL,
}

describe('buildReservationConfirmationEmail', () => {
  it('links the manage page with the token in the fragment, never in the query string', () => {
    const { html, text } = buildReservationConfirmationEmail(confirmationInput)

    const manageUrl = `${WEB_APP_URL}/r/${RESERVATION_ID}#token=${RESERVATION_TOKEN}`
    expect(html).toContain(`href="${manageUrl}"`)
    expect(text).toContain(`Gérer ma réservation :\n${manageUrl}`)
    expect(text).not.toContain('?token=')
  })

  it('names the guest, the gift and the list, and links the shop directly', () => {
    const { subject, html, text } = buildReservationConfirmationEmail(confirmationInput)

    expect(subject).toBe("C'est réservé : Service à thé")
    expect(text).toContain("Merci Marie, c'est réservé.")
    expect(text).toContain(
      'Vous avez réservé Service à thé sur la liste « Le mariage de Léa & Axel »',
    )
    expect(html).toContain(`href="${SHOP_URL}"`)
    expect(html).toContain('<strong>Le mariage de Léa &amp; Axel</strong>')
  })

  it('invites the guest to create an account, without making it a requirement', () => {
    const { html, text } = buildReservationConfirmationEmail({ ...confirmationInput, locale: 'en' })

    expect(html).toContain(`href="${WEB_APP_URL}/auth/signup"`)
    expect(text).toContain(`Create a free account (${WEB_APP_URL}/auth/signup) if you like`)
  })

  it('leaves the shop paragraph out when the gift has no shop link', () => {
    const { text } = buildReservationConfirmationEmail({ ...confirmationInput, shopUrl: null })

    expect(text).not.toContain(SHOP_URL)
    expect(text).not.toContain('boutique')
  })

  it('uses the reservation banner', () => {
    const { html } = buildReservationConfirmationEmail(confirmationInput)

    expect(html).toContain('banner-reservation.png')
    expect(html).toContain('bgcolor="#A8E0C0"')
  })
})

describe('buildReservationCancellationEmail', () => {
  it('confirms the cancellation, links the public list and says the address is gone', () => {
    const { subject, html, text } = buildReservationCancellationEmail({
      locale: 'en',
      giftName: 'Tea set',
      listTitle: 'Our wedding',
      listSlug: 'our-wedding',
    })

    expect(subject).toBe('Reservation cancelled: Tea set')
    expect(text).toContain('You cancelled your reservation of Tea set on the list “Our wedding”')
    expect(html).toContain(`href="${WEB_APP_URL}/l/our-wedding"`)
    expect(text).toContain('Your address was deleted with the reservation')
    expect(html).toContain('banner-reservation.png')
  })
})

describe('buildReservationDigestEmail', () => {
  const digestInput = {
    locale: 'fr' as const,
    listId: LIST_ID,
    listTitle: 'Noël',
    reservationCount: 3,
  }

  it('gives the number of new reservations and links the owner list page', () => {
    const { subject, html, text } = buildReservationDigestEmail(digestInput)

    expect(subject).toBe('3 nouvelles réservations sur « Noël »')
    expect(text).toContain('3 nouvelles réservations sur votre liste.')
    expect(html).toContain(`href="${WEB_APP_URL}/lists/${LIST_ID}"`)
    expect(html).toContain('banner-reservation.png')
  })

  it('uses the singular for one reservation', () => {
    const { subject } = buildReservationDigestEmail({
      ...digestInput,
      locale: 'en',
      reservationCount: 1,
    })

    expect(subject).toBe('1 new reservation on “Noël”')
  })

  it('explains why it is sent and links the email preferences', () => {
    const { html, text } = buildReservationDigestEmail({ ...digestInput, locale: 'en' })

    expect(text).toContain('you turned on “A gift was reserved on my lists” in your profile')
    expect(html).toContain(`href="${WEB_APP_URL}/profile/emails"`)
    expect(text).toContain('One email a day at most.')
  })
})
