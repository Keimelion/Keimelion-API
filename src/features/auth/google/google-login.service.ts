import { ErrorCode, HttpStatus } from '@keimelion/sdk/enums'
import type { Locale } from '@keimelion/sdk/enums'
import type { GoogleLoginRequestParsed, GoogleLoginResponseParsed } from '@keimelion/sdk/schemas'
import { findUserByGoogleId } from '../../../db/entities/users/users.repository.js'
import type { User } from '../../../db/entities/users/users.schema.js'
import { EMAIL_DEFAULT_LOCALE } from '../../../shared/mail/mail.locale.js'
import type { ServiceResult } from '../../../shared/types/service.js'
import { toUserDetail } from '../../../shared/types/user.js'
import type { UserRowWithAvatar } from '../../../shared/types/user.js'
import { readErrorName } from '../../../shared/utils/error.js'
import { logger } from '../../../shared/utils/logger.js'
import { downloadPublicImage } from '../../../shared/utils/public-image.js'
import { serviceError } from '../../../shared/utils/response.js'
import { insertGoogleUser } from '../../users/users.repository.js'
import {
  adoptBrowserLocale,
  createAccountWithSession,
  maybeAttachAvatar,
  openSession,
  resolveSessionDenial,
} from '../auth.service.js'
import type { OpenedSession } from '../auth.service.js'
import { fetchGoogleIdentity } from './google-identity.js'
import type { GoogleIdentity } from './google-identity.js'
import { buildUsernameCandidates } from './google-username.js'

const PICTURE_IMPORT_FAILED_EVENT = 'auth_google_picture_import_failed'

// Google serves a 96 px picture by default, too small for the profile page
const PICTURE_SIZE_SUFFIX = /=s\d+-c$/
const LARGE_PICTURE_SIZE_SUFFIX = '=s400-c'

export async function loginWithGoogle(
  input: GoogleLoginRequestParsed,
  browserLocale: Locale | null,
): Promise<ServiceResult<GoogleLoginResponseParsed>> {
  const identity = await fetchGoogleIdentity(input)
  if ('errorCode' in identity) return serviceError(identity.errorCode)

  const user = await findUserByGoogleId(identity.googleId)
  if (user) return openExistingAccount(user, browserLocale)
  return registerGoogleAccount(identity, browserLocale ?? EMAIL_DEFAULT_LOCALE)
}

async function openExistingAccount(
  user: UserRowWithAvatar,
  browserLocale: Locale | null,
): Promise<ServiceResult<GoogleLoginResponseParsed>> {
  if (user.deletedAt) return serviceError(ErrorCode.UNAUTHORIZED)

  const sessionDenial = resolveSessionDenial(user)
  if (sessionDenial) return serviceError(sessionDenial)

  const session = await openSession(await adoptBrowserLocale(user, browserLocale))
  return {
    data: { ...session.tokens, user: toUserDetail(session.user), isNewAccount: false },
    httpStatus: HttpStatus.OK,
  }
}

async function registerGoogleAccount(
  identity: GoogleIdentity,
  locale: Locale,
): Promise<ServiceResult<GoogleLoginResponseParsed>> {
  if (!identity.isEmailVerified) return serviceError(ErrorCode.OAUTH_EMAIL_NOT_VERIFIED)

  const registration = await createGoogleAccount(identity, locale)
  if ('errorCode' in registration) return serviceError(registration.errorCode)

  const user = await importPicture(registration.user, identity.pictureUrl)
  return {
    data: { ...registration.tokens, user: toUserDetail(user), isNewAccount: true },
    httpStatus: HttpStatus.OK,
  }
}

// The unique constraints decide whether the email or a username is taken. An account that already holds
// the email is never linked: signing in with Google must not open an account protected by a password.
async function createGoogleAccount(
  { googleId, email, firstName }: GoogleIdentity,
  locale: Locale,
): Promise<OpenedSession<User> | { errorCode: ErrorCode }> {
  for (const username of buildUsernameCandidates(firstName)) {
    const registration = await createAccountWithSession((tx) =>
      insertGoogleUser({ googleId, email, username, locale }, tx),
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
    const picture = await downloadPublicImage(toLargePictureUrl(pictureUrl))
    const outcome = await maybeAttachAvatar(user, picture)
    if ('errorCode' in outcome) return userWithoutPicture
    return { ...outcome.row, avatarImage: outcome.avatarImage }
  } catch (error: unknown) {
    logger.warn({ event: PICTURE_IMPORT_FAILED_EVENT, errorName: readErrorName(error) })
    return userWithoutPicture
  }
}

function toLargePictureUrl(pictureUrl: string): URL {
  return new URL(pictureUrl.replace(PICTURE_SIZE_SUFFIX, LARGE_PICTURE_SIZE_SUFFIX))
}
