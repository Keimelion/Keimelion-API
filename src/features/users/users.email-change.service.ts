import { randomBytes } from 'crypto'
import { ErrorCode, HttpStatus } from '@keimelion/sdk/enums'
import type { Locale } from '@keimelion/sdk/enums'
import { EMAIL_CHANGE_TOKEN_TTL_HOURS } from '@keimelion/sdk/schemas'
import type {
  UsersConfirmEmailChangeRequestParsed,
  UsersConfirmEmailChangeResponseParsed,
  UsersRequestEmailChangeRequestParsed,
  UsersRequestEmailChangeResponseParsed,
} from '@keimelion/sdk/schemas'
import { env } from '../../config/env.js'
import { db } from '../../db/client.js'
import {
  consumeEmailChangeRequest,
  isEmailRequestedByAnotherUser,
  saveEmailChangeRequest,
} from '../../db/entities/email-change-requests/email-change-requests.repository.js'
import { deleteUserTokensOfEveryType } from '../../db/entities/user-tokens/user-tokens.repository.js'
import { findUserById } from '../../db/entities/users/users.repository.js'
import { findUserUniqueErrorCode } from '../../db/entities/users/users.unique-violations.js'
import { revokeAllUserSessions } from '../../shared/db/user-sessions.js'
import { NodeEnvs } from '../../shared/enums/node-env.js'
import { sendMailInBackground } from '../../shared/mail/mail.background.js'
import type { ServiceResult } from '../../shared/types/service.js'
import { hashSha256Hex, verifyPassword } from '../../shared/utils/hash.js'
import { serviceError } from '../../shared/utils/response.js'
import { ONE_HOUR_MS } from '../../shared/utils/time.js'
import { buildEmailChangeConfirmationEmail } from './emails/email-change-confirmation.email.js'
import { buildEmailChangeWarningEmail } from './emails/email-change-warning.email.js'
import { isEmailUsedByAnotherUser, replaceEmail } from './users.repository.js'

const EMAIL_CHANGE_TOKEN_BYTE_LENGTH = 32
const EMAIL_CHANGE_REQUESTED_MESSAGE = 'A confirmation link has been sent to the new address'
const EMAIL_CHANGED_MESSAGE = 'Email changed successfully'
const CONFIRMATION_EMAIL_FAILED_EVENT = 'users_email_change_confirmation_email_failed'
const WARNING_EMAIL_FAILED_EVENT = 'users_email_change_warning_email_failed'

// Outside production the token is returned, like the one of the password reset
type RequestEmailChangeResult = UsersRequestEmailChangeResponseParsed & {
  emailChangeToken?: string
}

export async function requestEmailChange(
  userId: string,
  input: UsersRequestEmailChangeRequestParsed,
  emailLocale: Locale,
): Promise<ServiceResult<RequestEmailChangeResult>> {
  const user = await findUserById(userId)
  if (!user) return serviceError(ErrorCode.NOT_FOUND)
  if (!user.passwordHash) return serviceError(ErrorCode.INVALID_OPERATION)
  if (!user.emailVerifiedAt) return serviceError(ErrorCode.EMAIL_NOT_VERIFIED)
  if (!(await verifyPassword(input.currentPassword, user.passwordHash))) {
    return serviceError(ErrorCode.INVALID_CREDENTIALS)
  }

  const now = new Date()
  const isUnchanged = user.email.toLowerCase() === input.newEmail
  if (isUnchanged || (await isEmailTaken(input.newEmail, userId, now))) {
    return serviceError(ErrorCode.CONFLICT)
  }

  const rawToken = randomBytes(EMAIL_CHANGE_TOKEN_BYTE_LENGTH).toString('hex')
  const storage = await runUserWrite(() =>
    saveEmailChangeRequest(
      {
        userId,
        newEmail: input.newEmail,
        tokenHash: hashSha256Hex(rawToken),
        expiresAt: new Date(now.getTime() + EMAIL_CHANGE_TOKEN_TTL_HOURS * ONE_HOUR_MS),
      },
      now,
    ),
  )
  if ('errorCode' in storage) return serviceError(storage.errorCode)

  sendEmailChangeEmails({
    username: user.username,
    currentEmail: user.email,
    newEmail: input.newEmail,
    rawToken,
    locale: emailLocale,
  })

  return {
    data: {
      message: EMAIL_CHANGE_REQUESTED_MESSAGE,
      ...(env.NODE_ENV !== NodeEnvs.PRODUCTION && { emailChangeToken: rawToken }),
    },
    httpStatus: HttpStatus.OK,
  }
}

export async function confirmEmailChange(
  input: UsersConfirmEmailChangeRequestParsed,
): Promise<ServiceResult<UsersConfirmEmailChangeResponseParsed>> {
  const change = await runUserWrite(() => applyEmailChangeAndSignOut(hashSha256Hex(input.token)))
  if ('errorCode' in change) return serviceError(change.errorCode)
  if (!change.result) return serviceError(ErrorCode.INVALID_EMAIL_CHANGE_TOKEN)

  return { data: { message: EMAIL_CHANGED_MESSAGE }, httpStatus: HttpStatus.OK }
}

function applyEmailChangeAndSignOut(tokenHash: string): Promise<boolean> {
  return db.transaction(async (tx) => {
    const now = new Date()
    const request = await consumeEmailChangeRequest(tokenHash, now, tx)
    if (request === null) return false
    if (!(await replaceEmail(request.userId, request.newEmail, now, tx))) return false
    // The reset and verification links sent to the previous address die with it
    await deleteUserTokensOfEveryType(request.userId, tx)
    await revokeAllUserSessions(request.userId, tx)
    return true
  })
}

// Taken: the email of another account, or the address another account is confirming right now.
async function isEmailTaken(email: string, userId: string, now: Date): Promise<boolean> {
  if (await isEmailUsedByAnotherUser(email, userId)) return true
  return isEmailRequestedByAnotherUser(email, userId, now)
}

// The unique indexes have the last word on an address claimed since the availability check.
async function runUserWrite<T>(
  write: () => Promise<T>,
): Promise<{ result: T } | { errorCode: ErrorCode }> {
  try {
    return { result: await write() }
  } catch (error) {
    const errorCode = findUserUniqueErrorCode(error)
    if (errorCode === null) throw error
    return { errorCode }
  }
}

interface EmailChangeEmailsInput {
  username: string | null
  currentEmail: string
  newEmail: string
  rawToken: string
  locale: Locale
}

// The warning never names the new address: whoever reads the old mailbox learns nothing from it.
function sendEmailChangeEmails(input: EmailChangeEmailsInput): void {
  sendMailInBackground(CONFIRMATION_EMAIL_FAILED_EVENT, () => ({
    to: input.newEmail,
    ...buildEmailChangeConfirmationEmail({
      locale: input.locale,
      username: input.username,
      emailChangeToken: input.rawToken,
      validityHours: EMAIL_CHANGE_TOKEN_TTL_HOURS,
    }),
  }))
  sendMailInBackground(WARNING_EMAIL_FAILED_EVENT, () => ({
    to: input.currentEmail,
    ...buildEmailChangeWarningEmail({ locale: input.locale, username: input.username }),
  }))
}
