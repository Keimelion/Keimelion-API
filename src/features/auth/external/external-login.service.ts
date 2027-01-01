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
import { toCurrentUserDetail } from '../../../shared/types/user.js'
import type { UserRowWithAvatar } from '../../../shared/types/user.js'
import { readErrorName } from '../../../shared/utils/error.js'
import { logger } from '../../../shared/utils/logger.js'
import { downloadPublicImage } from '../../../shared/utils/public-image.js'
import { serviceError } from '../../../shared/utils/response.js'
import { loadCurrentUserDetail } from '../../users/current-user.js'
import { findUserByEmail, insertExternalUser } from '../../users/users.repository.js'
import {
  adoptBrowserLocale,
  createAccountWithSession,
  maybeAttachAvatar,
  openSession,
  resolveSessionDenial,
} from '../auth.service.js'
import type { OpenedSession } from '../auth.service.js'
import { linkAccountByEmail } from './external-email-link.js'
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

  const { email } = identity
  if (email === null || !identity.isEmailVerified) {
    return serviceError(ErrorCode.OAUTH_EMAIL_NOT_VERIFIED)
  }
  const emailOwner = await findUserByEmail(email)
  if (emailOwner !== undefined) return openEmailOwnerAccount(identity, emailOwner, browserLocale)
  if (!input.acceptsTerms) return serviceError(ErrorCode.OAUTH_ACCOUNT_NOT_FOUND)
  return registerExternalUser({ ...identity, email }, browserLocale ?? EMAIL_DEFAULT_LOCALE)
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
    data: {
      ...session.tokens,
      user: await loadCurrentUserDetail(session.user),
      isNewAccount: false,
      isNewlyLinked: false,
      isPasswordRemoved: false,
    },
    httpStatus: HttpStatus.OK,
  }
}

// A simultaneous sign-in with the same external account may have linked it first: it opens normally.
async function openEmailOwnerAccount(
  identity: ExternalIdentity,
  emailOwner: UserRowWithAvatar,
  browserLocale: Locale | null,
): Promise<ServiceResult<ExternalLoginResponseParsed>> {
  const link = await linkAccountByEmail(identity, emailOwner, browserLocale)
  if (!('errorCode' in link)) {
    return {
      data: {
        ...link.tokens,
        user: await loadCurrentUserDetail(link.user),
        isNewAccount: false,
        isNewlyLinked: true,
        isPasswordRemoved: link.isPasswordRemoved,
      },
      httpStatus: HttpStatus.OK,
    }
  }
  if (link.errorCode !== ErrorCode.OAUTH_EMAIL_TAKEN) return serviceError(link.errorCode)
  const linkedUser = await findUserByExternalAccount(identity)
  if (linkedUser === null) return serviceError(link.errorCode)
  return openExistingAccount(linkedUser, browserLocale)
}

interface RegistrableIdentity extends ExternalIdentity {
  email: string
}

async function registerExternalUser(
  identity: RegistrableIdentity,
  locale: Locale,
): Promise<ServiceResult<ExternalLoginResponseParsed>> {
  const registration = await createExternalUser(identity, locale)
  if ('errorCode' in registration) return serviceError(registration.errorCode)

  const user = await importPicture(registration.user, identity.pictureUrl)
  return {
    data: {
      ...registration.tokens,
      user: toCurrentUserDetail(user, [identity.provider]),
      isNewAccount: true,
      isNewlyLinked: false,
      isPasswordRemoved: false,
    },
    httpStatus: HttpStatus.OK,
  }
}

// The unique constraints decide whether the email or a username is taken: an account created with the
// email since the lookup is not linked here, the visitor tries again.
async function createExternalUser(
  { provider, providerAccountId, email, firstName }: RegistrableIdentity,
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
