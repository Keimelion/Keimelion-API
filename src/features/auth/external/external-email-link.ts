import { and, eq, isNull } from 'drizzle-orm'
import { ErrorCode } from '@keimelion/sdk/enums'
import type { Locale } from '@keimelion/sdk/enums'
import { db } from '../../../db/client.js'
import type { DbTransaction } from '../../../db/client.js'
import { cancelEmailChangeRequest } from '../../../db/entities/email-change-requests/email-change-requests.repository.js'
import {
  deleteUserExternalAccounts,
  hasExternalAccount,
  insertExternalAccount,
} from '../../../db/entities/external-accounts/external-accounts.repository.js'
import { deleteUserTokensOfEveryType } from '../../../db/entities/user-tokens/user-tokens.repository.js'
import { lockSignInState } from '../../../db/entities/users/users.repository.js'
import { users } from '../../../db/entities/users/users.schema.js'
import { revokeAllUserSessions } from '../../../shared/db/user-sessions.js'
import { EMAIL_DEFAULT_LOCALE } from '../../../shared/mail/mail.locale.js'
import type { UserRowWithAvatar } from '../../../shared/types/user.js'
import { LinkedPasswordStates } from '../../users/emails/provider-linked.email.js'
import type { LinkedPasswordState } from '../../users/emails/provider-linked.email.js'
import { sendProviderLinkedEmail } from '../../users/users.sign-in-emails.js'
import { claimUnverifiedUser } from '../../users/users.repository.js'
import { adoptBrowserLocale, openSession } from '../auth.service.js'
import type { OpenedSession } from '../auth.service.js'
import type { ExternalIdentity } from './external.types.js'

export interface EmailLink extends OpenedSession<UserRowWithAvatar> {
  isNewlyLinked: boolean
  isPasswordRemoved: boolean
}

interface StoredLink extends OpenedSession<UserRowWithAvatar> {
  isNewlyLinked: boolean
  passwordState: LinkedPasswordState
}

// Links the external account to the account that already uses its email, and signs in. Only a provider
// that runs the mailbox proves who owns it: for any other one, the owner signs in the usual way and
// links it from their profile. An account that already has an account of this provider keeps it: the
// visitor owns the mailbox, so they sign in and nothing is replaced.
export async function linkAccountByEmail(
  identity: ExternalIdentity,
  emailOwner: UserRowWithAvatar,
  browserLocale: Locale | null,
): Promise<EmailLink | { errorCode: ErrorCode }> {
  if (!identity.isEmailAuthoritative) return { errorCode: ErrorCode.OAUTH_EMAIL_TAKEN }
  if (emailOwner.deletedAt) return { errorCode: ErrorCode.UNAUTHORIZED }
  if (emailOwner.bannedAt) return { errorCode: ErrorCode.ACCOUNT_BANNED }

  const link = await db.transaction((tx) => storeLinkWithSession(identity, emailOwner, tx))
  if (link === null) return { errorCode: ErrorCode.OAUTH_EMAIL_TAKEN }

  const user = await adoptBrowserLocale(link.user, browserLocale)
  if (link.isNewlyLinked) {
    sendProviderLinkedEmail({
      email: user.email,
      username: user.username,
      provider: identity.provider,
      passwordState: link.passwordState,
      locale: user.locale ?? EMAIL_DEFAULT_LOCALE,
    })
  }
  return {
    tokens: link.tokens,
    user,
    isNewlyLinked: link.isNewlyLinked,
    isPasswordRemoved: link.passwordState === LinkedPasswordStates.REMOVED,
  }
}

// Null when the account changed since it was read, or the external account was just linked to another one.
async function storeLinkWithSession(
  { provider, providerAccountId }: ExternalIdentity,
  emailOwner: UserRowWithAvatar,
  tx: DbTransaction,
): Promise<StoredLink | null> {
  // Locked before the account, like everywhere else: see user-tokens.repository.ts
  if (emailOwner.emailVerifiedAt === null) await cancelEmailChangeRequest(emailOwner.id, tx)
  const signInState = await lockSignInState(
    and(
      eq(users.id, emailOwner.id),
      eq(users.email, emailOwner.email),
      isNull(users.deletedAt),
      isNull(users.bannedAt),
    ),
    tx,
  )
  if (signInState === null) return null

  const isUnverified = signInState.emailVerifiedAt === null
  const user = isUnverified ? await claimAccount(emailOwner, tx) : emailOwner
  const isNewlyLinked = await insertExternalAccount(
    { userId: user.id, provider, providerAccountId },
    tx,
  )
  if (!isNewlyLinked && !(await hasExternalAccount(user.id, provider, tx))) return null
  const session = await openSession(user, tx)
  return {
    ...session,
    isNewlyLinked,
    passwordState: resolvePasswordState(signInState.passwordHash, isUnverified),
  }
}

// Nobody had proved they own this address: someone else may have signed up with it. Every way in they
// could still hold goes: password, sessions, email links and the external accounts they linked.
async function claimAccount(
  emailOwner: UserRowWithAvatar,
  tx: DbTransaction,
): Promise<UserRowWithAvatar> {
  const claimedUser = await claimUnverifiedUser(emailOwner.id, tx)
  await deleteUserTokensOfEveryType(emailOwner.id, tx)
  await deleteUserExternalAccounts(emailOwner.id, tx)
  await revokeAllUserSessions(emailOwner.id, tx)
  return { ...emailOwner, ...claimedUser }
}

function resolvePasswordState(
  passwordHash: string | null,
  isUnverified: boolean,
): LinkedPasswordState {
  if (passwordHash === null) return LinkedPasswordStates.NONE
  return isUnverified ? LinkedPasswordStates.REMOVED : LinkedPasswordStates.KEPT
}
