import { UserRoles } from '@keimelion/sdk/enums'
import type { Locale } from '@keimelion/sdk/enums'
import { buildStaffInvitationEmail } from '../../features/admin/users/emails/staff-invitation.email.js'
import { buildUserInvitationEmail } from '../../features/admin/users/emails/user-invitation.email.js'
import { buildEmailVerificationEmail } from '../../features/auth/emails/email-verification.email.js'
import { buildPasswordResetEmail } from '../../features/auth/emails/password-reset.email.js'
import { buildListInvitationEmail } from '../../features/lists/emails/list-invitation.email.js'
import { buildReservationCancellationEmail } from '../../features/reservations/emails/reservation-cancellation.email.js'
import { buildReservationConfirmationEmail } from '../../features/reservations/emails/reservation-confirmation.email.js'
import { buildReservationDigestEmail } from '../../features/reservations/emails/reservation-digest.email.js'
import { buildEmailChangeConfirmationEmail } from '../../features/users/emails/email-change-confirmation.email.js'
import { buildEmailChangeWarningEmail } from '../../features/users/emails/email-change-warning.email.js'
import {
  LinkedPasswordStates,
  buildProviderLinkedEmail,
} from '../../features/users/emails/provider-linked.email.js'
import { buildProviderUnlinkedEmail } from '../../features/users/emails/provider-unlinked.email.js'
import type { RenderedEmail } from '../../shared/mail/shell/email-shell.js'

const SAMPLE_USERNAME = 'camille'
const SAMPLE_VERIFY_TOKEN = '00000000-0000-4000-8000-000000000176'
const SAMPLE_RESET_TOKEN = 'a1b2c3d4'.repeat(8)
const SAMPLE_STAFF_EMAIL = 'camille@example.com'
const SAMPLE_INVITER_NAME = 'Léa Martin'
const SAMPLE_INVITER_EMAIL = 'lea@example.com'
const SAMPLE_LIST_NAME = 'Le mariage de Léa & Axel'
const SAMPLE_VALIDITY_HOURS = 24
const SAMPLE_RESET_VALIDITY_HOURS = 1
const SAMPLE_INVITE_VALIDITY_DAYS = 7
const SAMPLE_PROVIDER_NAME = 'Google'
const SAMPLE_RESERVER_NAME = 'Marie'
const SAMPLE_GIFT_NAME = 'Service à thé en porcelaine'
const SAMPLE_LIST_ID = '00000000-0000-4000-8000-000000000200'
const SAMPLE_LIST_SLUG = 'mariage-lea-axel'
const SAMPLE_RESERVATION_ID = '00000000-0000-4000-8000-000000000201'
const SAMPLE_RESERVATION_TOKEN = 'rsv_Xq3vS4mpLeReservationTokenForPreview00001'
const SAMPLE_SHOP_URL = 'https://www.example.com/service-a-the'
const SAMPLE_RESERVATION_COUNT = 3

export interface CatalogEmail {
  name: string
  description: string
  render: (locale: Locale) => RenderedEmail
}

// Every email the API sends, rendered with sample data. Used by `mail:dev` and `mail:test` only.
export const EMAIL_CATALOG: CatalogEmail[] = [
  {
    name: 'email-verification',
    description: 'Registration: verify the email address (web app link)',
    render: (locale) =>
      buildEmailVerificationEmail({
        locale,
        username: SAMPLE_USERNAME,
        verifyToken: SAMPLE_VERIFY_TOKEN,
        validityHours: SAMPLE_VALIDITY_HOURS,
      }),
  },
  {
    name: 'password-reset',
    description: 'Forgot password of a regular user (web app link)',
    render: (locale) =>
      buildPasswordResetEmail({
        locale,
        username: SAMPLE_USERNAME,
        role: UserRoles.USER,
        resetToken: SAMPLE_RESET_TOKEN,
        validityHours: SAMPLE_RESET_VALIDITY_HOURS,
      }),
  },
  {
    name: 'password-reset-staff',
    description: 'Forgot password of a moderator or admin (Backoffice link)',
    render: (locale) =>
      buildPasswordResetEmail({
        locale,
        username: SAMPLE_USERNAME,
        role: UserRoles.MODERATOR,
        resetToken: SAMPLE_RESET_TOKEN,
        validityHours: SAMPLE_RESET_VALIDITY_HOURS,
      }),
  },
  {
    name: 'email-change-confirmation',
    description: 'Email change: confirm the new address (web app link)',
    render: (locale) =>
      buildEmailChangeConfirmationEmail({
        locale,
        username: SAMPLE_USERNAME,
        emailChangeToken: SAMPLE_RESET_TOKEN,
        validityHours: SAMPLE_RESET_VALIDITY_HOURS,
      }),
  },
  {
    name: 'email-change-warning',
    description: 'Email change: warning sent to the current address',
    render: (locale) => buildEmailChangeWarningEmail({ locale, username: SAMPLE_USERNAME }),
  },
  {
    name: 'provider-linked',
    description: 'External provider linked, the password still works',
    render: (locale) =>
      buildProviderLinkedEmail({
        locale,
        username: SAMPLE_USERNAME,
        providerName: SAMPLE_PROVIDER_NAME,
        passwordState: LinkedPasswordStates.KEPT,
      }),
  },
  {
    name: 'provider-linked-password-removed',
    description: 'External provider linked to an unverified account: its old password was removed',
    render: (locale) =>
      buildProviderLinkedEmail({
        locale,
        username: SAMPLE_USERNAME,
        providerName: SAMPLE_PROVIDER_NAME,
        passwordState: LinkedPasswordStates.REMOVED,
      }),
  },
  {
    name: 'provider-unlinked',
    description: 'External provider unlinked from the profile',
    render: (locale) =>
      buildProviderUnlinkedEmail({
        locale,
        username: SAMPLE_USERNAME,
        providerName: SAMPLE_PROVIDER_NAME,
      }),
  },
  {
    name: 'staff-invitation',
    description: 'Admin creates a moderator or admin: set the password (Backoffice link)',
    render: (locale) =>
      buildStaffInvitationEmail({
        locale,
        username: SAMPLE_USERNAME,
        role: UserRoles.MODERATOR,
        email: SAMPLE_STAFF_EMAIL,
        setPasswordToken: SAMPLE_RESET_TOKEN,
        validityHours: SAMPLE_VALIDITY_HOURS,
      }),
  },
  {
    name: 'user-invitation',
    description: 'Admin creates a regular user: set the password (web app link)',
    render: (locale) =>
      buildUserInvitationEmail({
        locale,
        username: SAMPLE_USERNAME,
        email: SAMPLE_STAFF_EMAIL,
        setPasswordToken: SAMPLE_RESET_TOKEN,
        validityHours: SAMPLE_VALIDITY_HOURS,
      }),
  },
  {
    name: 'list-invitation',
    description: 'List owner invites a collaborator (web app link)',
    render: (locale) =>
      buildListInvitationEmail({
        locale,
        inviterName: SAMPLE_INVITER_NAME,
        inviterEmail: SAMPLE_INVITER_EMAIL,
        listName: SAMPLE_LIST_NAME,
        inviteToken: SAMPLE_RESET_TOKEN,
        validityDays: SAMPLE_INVITE_VALIDITY_DAYS,
      }),
  },
  {
    name: 'reservation-confirmation',
    description: 'Guest reserves with an email: manage link, shop link, account invitation',
    render: (locale) =>
      buildReservationConfirmationEmail({
        locale,
        reserverName: SAMPLE_RESERVER_NAME,
        giftName: SAMPLE_GIFT_NAME,
        listTitle: SAMPLE_LIST_NAME,
        reservationId: SAMPLE_RESERVATION_ID,
        reservationToken: SAMPLE_RESERVATION_TOKEN,
        shopUrl: SAMPLE_SHOP_URL,
      }),
  },
  {
    name: 'reservation-cancellation',
    description: 'Guest cancels a reservation made with an email',
    render: (locale) =>
      buildReservationCancellationEmail({
        locale,
        giftName: SAMPLE_GIFT_NAME,
        listTitle: SAMPLE_LIST_NAME,
        listSlug: SAMPLE_LIST_SLUG,
      }),
  },
  {
    name: 'reservation-digest',
    description: 'Daily "a gift was reserved" digest for owners and editors who opted in',
    render: (locale) =>
      buildReservationDigestEmail({
        locale,
        listId: SAMPLE_LIST_ID,
        listTitle: SAMPLE_LIST_NAME,
        reservationCount: SAMPLE_RESERVATION_COUNT,
      }),
  },
]

export function findCatalogEmail(name: string): CatalogEmail | null {
  return EMAIL_CATALOG.find((email) => email.name === name) ?? null
}
