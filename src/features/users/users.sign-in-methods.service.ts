import { and, eq } from 'drizzle-orm'
import { ErrorCode, HttpStatus } from '@keimelion/sdk/enums'
import type { ExternalProvider, Locale } from '@keimelion/sdk/enums'
import type {
  UsersLinkProviderRequestParsed,
  UsersSetPasswordRequestParsed,
  UsersSignInMethodsResponseParsed,
  UsersUnlinkProviderRequestParsed,
} from '@keimelion/sdk/schemas'
import { db } from '../../db/client.js'
import {
  deleteExternalAccount,
  findUserByExternalAccount,
  insertExternalAccount,
} from '../../db/entities/external-accounts/external-accounts.repository.js'
import { deleteUserToken } from '../../db/entities/user-tokens/user-tokens.repository.js'
import {
  findUserById,
  findUserByIdWithAvatar,
  lockUser,
} from '../../db/entities/users/users.repository.js'
import { users } from '../../db/entities/users/users.schema.js'
import type { User } from '../../db/entities/users/users.schema.js'
import { UserTokenTypes } from '../../shared/enums/user-token-type.js'
import type { ServiceResult } from '../../shared/types/service.js'
import { hashPassword, verifyPassword } from '../../shared/utils/hash.js'
import { serviceError } from '../../shared/utils/response.js'
import { fetchExternalIdentity } from '../auth/external/external-identity.js'
import type { ExternalIdentity } from '../auth/external/external.types.js'
import { loadCurrentUserDetail } from './current-user.js'
import { LinkedPasswordStates } from './emails/provider-linked.email.js'
import { setFirstPassword } from './users.repository.js'
import { sendProviderLinkedEmail, sendProviderUnlinkedEmail } from './users.sign-in-emails.js'

type SignInMethodsResult = ServiceResult<UsersSignInMethodsResponseParsed>

interface LinkProviderInput {
  provider: ExternalProvider
  grant: UsersLinkProviderRequestParsed
  emailLocale: Locale
}

interface UnlinkProviderInput {
  provider: ExternalProvider
  request: UsersUnlinkProviderRequestParsed
  emailLocale: Locale
}

// The sessions stay open: this adds a way in, it does not replace one that may be compromised.
export async function setPassword(
  userId: string,
  input: UsersSetPasswordRequestParsed,
): Promise<SignInMethodsResult> {
  const passwordHash = await hashPassword(input.newPassword)
  const isSet = await db.transaction(async (tx) => {
    if (!(await setFirstPassword(userId, passwordHash, tx))) return false
    await deleteUserToken(userId, UserTokenTypes.PASSWORD_RESET, tx)
    return true
  })
  if (!isSet) return serviceError(ErrorCode.PASSWORD_ALREADY_SET)
  return respondWithUser(userId)
}

// The email of the external account does not matter: the user is signed in and chose this account.
export async function linkProvider(
  user: User,
  { provider, grant, emailLocale }: LinkProviderInput,
): Promise<SignInMethodsResult> {
  const identity = await fetchExternalIdentity(provider, grant)
  if ('errorCode' in identity) return serviceError(identity.errorCode)

  const { providerAccountId } = identity
  if (!(await insertExternalAccount({ userId: user.id, provider, providerAccountId }))) {
    return explainRefusedLink(user.id, identity)
  }

  sendProviderLinkedEmail({
    email: user.email,
    username: user.username,
    provider,
    passwordState:
      user.passwordHash === null ? LinkedPasswordStates.NONE : LinkedPasswordStates.KEPT,
    locale: emailLocale,
  })
  return respondWithUser(user.id)
}

export async function unlinkProvider(
  userId: string,
  { provider, request, emailLocale }: UnlinkProviderInput,
): Promise<SignInMethodsResult> {
  const user = await findUserById(userId)
  if (!user) return serviceError(ErrorCode.NOT_FOUND)
  if (user.passwordHash === null) return serviceError(ErrorCode.LAST_SIGN_IN_METHOD)
  if (!(await verifyPassword(request.currentPassword, user.passwordHash))) {
    return serviceError(ErrorCode.INVALID_CREDENTIALS)
  }

  const errorCode = await removeProvider(userId, user.passwordHash, provider)
  if (errorCode !== null) return serviceError(errorCode)

  sendProviderUnlinkedEmail({
    email: user.email,
    username: user.username,
    provider,
    locale: emailLocale,
  })
  return respondWithUser(userId)
}

// The password just checked must still be the one of the account: the user never loses their last way in.
function removeProvider(
  userId: string,
  checkedPasswordHash: string,
  provider: ExternalProvider,
): Promise<ErrorCode | null> {
  return db.transaction(async (tx) => {
    const lockedUserId = await lockUser(
      and(eq(users.id, userId), eq(users.passwordHash, checkedPasswordHash)),
      tx,
    )
    if (lockedUserId === null) return ErrorCode.INVALID_CREDENTIALS
    return (await deleteExternalAccount(userId, provider, tx)) ? null : ErrorCode.NOT_FOUND
  })
}

// Linking again the account already linked is not an error: a double submission ends up here.
async function explainRefusedLink(
  userId: string,
  identity: ExternalIdentity,
): Promise<SignInMethodsResult> {
  const holder = await findUserByExternalAccount(identity)
  if (holder === null) return serviceError(ErrorCode.OAUTH_PROVIDER_ALREADY_LINKED)
  if (holder.id !== userId) return serviceError(ErrorCode.OAUTH_ACCOUNT_IN_USE)
  return respondWithUser(userId)
}

async function respondWithUser(userId: string): Promise<SignInMethodsResult> {
  const user = await findUserByIdWithAvatar(userId)
  if (!user) return serviceError(ErrorCode.NOT_FOUND)
  return { data: { user: await loadCurrentUserDetail(user) }, httpStatus: HttpStatus.OK }
}
