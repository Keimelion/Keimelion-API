import { ErrorCode, HttpStatus } from '@keimelion/sdk/enums'
import type { ExternalProvider, Locale } from '@keimelion/sdk/enums'
import type {
  ExternalLoginRequestParsed,
  ExternalLoginResponseParsed,
} from '@keimelion/sdk/schemas'
import { findUserByExternalAccount } from '../../../db/entities/external-accounts/external-accounts.repository.js'
import type { User } from '../../../db/entities/users/users.schema.js'
import { EMAIL_DEFAULT_LOCALE } from '../../../shared/mail/mail.locale.js'
import type { ServiceResult } from '../../../shared/types/service.js'
import { toUserDetail } from '../../../shared/types/user.js'
import type { UserRowWithAvatar } from '../../../shared/types/user.js'
import { readErrorName } from '../../../shared/utils/error.js'
import { logger } from '../../../shared/utils/logger.js'
import { downloadPublicImage } from '../../../shared/utils/public-image.js'
import { serviceError } from '../../../shared/utils/response.js'
import { findUserByEmail, insertExternalUser } from '../../users/users.repository.js'
import {
  adoptBrowserLocale,
  createAccountWithSession,
  maybeAttachAvatar,
  openSession,
  resolveSessionDenial,
} from '../auth.service.js'
import type { OpenedSession } from '../auth.service.js'
import { fetchExternalIdentity } from './external-identity.js'
import type { ExternalIdentity } from './external.types.js'
import { buildUsernameCandidates } from './external-username.js'

const PICTURE_IMPORT_FAILED_EVENT = 'auth_external_picture_import_failed'

export async function loginWithProvider(
  provider: ExternalProvider,
  input: ExternalLoginRequestParsed,
  browserLocale: Locale | null,
): Promise<ServiceResult<ExternalLoginResponseParsed>> {
  const identity = await fetchExternalIdentity(provider, input)
  if ('errorCode' in identity) return serviceError(identity.errorCode)

  const user = await findUserByExternalAccount(identity)
  if (user !== null) return openExistingAccount(user, browserLocale)

  if (!identity.isEmailVerified) return serviceError(ErrorCode.OAUTH_EMAIL_NOT_VERIFIED)
  if (!input.acceptsTerms) return serviceError(await explainMissingAccount(identity.email))
  return registerExternalUser(identity, browserLocale ?? EMAIL_DEFAULT_LOCALE)
}

async function openExistingAccount(
  user: UserRowWithAvatar,
  browserLocale: Locale | null,
): Promise<ServiceResult<ExternalLoginResponseParsed>> {
  if (user.deletedAt) return serviceError(ErrorCode.UNAUTHORIZED)

  const sessionDenial = resolveSessionDenial(user)
  if (sessionDenial) return serviceError(sessionDenial)

  const session = await openSession(await adoptBrowserLocale(user, browserLocale))
  return {
    data: { ...session.tokens, user: toUserDetail(session.user), isNewAccount: false },
    httpStatus: HttpStatus.OK,
  }
}

// The provider vouches for the email, so its owner may learn that a Keimelion account uses it.
async function explainMissingAccount(email: string): Promise<ErrorCode> {
  const emailOwner = await findUserByEmail(email)
  return emailOwner === undefined ? ErrorCode.OAUTH_ACCOUNT_NOT_FOUND : ErrorCode.OAUTH_EMAIL_TAKEN
}

async function registerExternalUser(
  identity: ExternalIdentity,
  locale: Locale,
): Promise<ServiceResult<ExternalLoginResponseParsed>> {
  const registration = await createExternalUser(identity, locale)
  if ('errorCode' in registration) return serviceError(registration.errorCode)

  const user = await importPicture(registration.user, identity.pictureUrl)
  return {
    data: { ...registration.tokens, user: toUserDetail(user), isNewAccount: true },
    httpStatus: HttpStatus.OK,
  }
}

// The unique constraints decide whether the email or a username is taken. An account that already holds
// the email is never linked: an external service must not open an account protected by a password.
async function createExternalUser(
  { provider, providerAccountId, email, firstName }: ExternalIdentity,
  locale: Locale,
): Promise<OpenedSession<User> | { errorCode: ErrorCode }> {
  for (const username of buildUsernameCandidates(firstName)) {
    const registration = await createAccountWithSession((tx) =>
      insertExternalUser({ provider, providerAccountId, email, username, locale }, tx),
    )
    if (!('errorCode' in registration)) return registration
    if (registration.errorCode === ErrorCode.CONFLICT) {
      return { errorCode: ErrorCode.OAUTH_EMAIL_TAKEN }
    }
    if (registration.errorCode !== ErrorCode.USERNAME_TAKEN) return registration
  }
  return { errorCode: ErrorCode.USER_CREATION_FAILED }
}

// The account exists by now: a picture that cannot be imported never fails the sign-in.
async function importPicture(user: User, pictureUrl: string | null): Promise<UserRowWithAvatar> {
  const userWithoutPicture = { ...user, avatarImage: null }
  if (pictureUrl === null) return userWithoutPicture
  try {
    const picture = await downloadPublicImage(new URL(pictureUrl))
    const outcome = await maybeAttachAvatar(user, picture)
    if ('errorCode' in outcome) return userWithoutPicture
    return { ...outcome.row, avatarImage: outcome.avatarImage }
  } catch (error: unknown) {
    logger.warn({ event: PICTURE_IMPORT_FAILED_EVENT, errorName: readErrorName(error) })
    return userWithoutPicture
  }
}
