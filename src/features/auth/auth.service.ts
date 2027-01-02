import { randomUUID, randomBytes } from 'crypto'
import { env } from '../../config/env.js'
import { db } from '../../db/client.js'
import type { DbTransaction } from '../../db/client.js'
import { ErrorCode, HttpStatus } from '@keimelion/sdk/enums'
import type { Locale } from '@keimelion/sdk/enums'
import { NodeEnvs } from '../../shared/enums/node-env.js'
import { UserTokenTypes } from '../../shared/enums/user-token-type.js'
import { sendMailInBackground } from '../../shared/mail/mail.background.js'
import { revokeAllUserSessions } from '../../shared/db/user-sessions.js'
import { serviceError } from '../../shared/utils/response.js'
import { readErrorName } from '../../shared/utils/error.js'
import { hashPassword, verifyPassword, hashSha256Hex } from '../../shared/utils/hash.js'
import { logger } from '../../shared/utils/logger.js'
import { ONE_HOUR_MS, ONE_SECOND_MS } from '../../shared/utils/time.js'
import { buildEmailVerificationEmail } from './emails/email-verification.email.js'
import { buildPasswordResetEmail } from './emails/password-reset.email.js'
import { signJwt } from './jwt.service.js'
import type { JwtPayload } from './jwt.service.js'
import {
  findUserByEmail,
  insertUser,
  markEmailAsVerified,
  renewEmailVerifyToken,
  resetUserPassword,
  setUserLocaleIfUnset,
  updateUserProfile,
} from '../users/users.repository.js'
import { processOptionalImage, runWithImageRollback } from '../uploads/images.service.js'
import { loadCurrentUserDetail } from '../users/current-user.js'
import { isActiveAccount, toCurrentUserDetail } from '../../shared/types/user.js'
import type { User } from '../../db/entities/users/users.schema.js'
import type { UserToken } from '../../db/entities/user-tokens/user-tokens.schema.js'
import type { Image } from '../../db/entities/images/images.schema.js'
import {
  storeSessionAndUpdateActivity,
  revokeTokenAndUpdateActivity,
  rotateRefreshTokenAndIssueAccessToken,
} from './auth.repository.js'
import {
  consumeUserToken,
  findLiveUserTokenWithUser,
  saveUserToken,
} from '../../db/entities/user-tokens/user-tokens.repository.js'
import { cancelEmailChangeRequest } from '../../db/entities/email-change-requests/email-change-requests.repository.js'
import { findRefreshTokenByHash } from '../../db/entities/refresh-tokens/refresh-tokens.repository.js'
import { findUserById, findUserByIdWithAvatar } from '../../db/entities/users/users.repository.js'
import {
  consumeExtensionCode,
  insertExtensionCode,
} from '../../db/entities/extension-codes/extension-codes.repository.js'
import { isEmailVerificationOverdue } from '../../db/entities/users/users.email-verification.js'
import { findUserUniqueErrorCode } from '../../db/entities/users/users.unique-violations.js'
import {
  EXTENSION_CODE_HEX_LENGTH,
  EXTENSION_CODE_TTL_SECONDS,
  RESEND_VERIFICATION_COOLDOWN_SECONDS,
} from '@keimelion/sdk/schemas'
import type {
  ExtensionCodeCreateResponseParsed,
  ExtensionCodeExchangeRequestParsed,
  ExtensionCodeExchangeResponseParsed,
  ForgotPasswordRequestParsed,
  ForgotPasswordResponseParsed,
  LoginRequestParsed,
  LoginResponseParsed,
  LogoutResponseParsed,
  RefreshResponseParsed,
  RegisterRequestParsed,
  RegisterResponseParsed,
  ResendVerificationRequestParsed,
  ResendVerificationResponseParsed,
  ResetPasswordRequestParsed,
  ResetPasswordResponseParsed,
  VerifyEmailRequestParsed,
  VerifyEmailResponseParsed,
} from '@keimelion/sdk/schemas'
import type { ServiceResult } from '../../shared/types/service.js'

const PASSWORD_RESET_TOKEN_TTL_HOURS = 1
const REFRESH_TOKEN_BYTE_LENGTH = 32
const HEX_CHARACTERS_PER_BYTE = 2
const EXTENSION_CODE_BYTE_LENGTH = EXTENSION_CODE_HEX_LENGTH / HEX_CHARACTERS_PER_BYTE
const EXTENSION_CODE_TTL_MS = EXTENSION_CODE_TTL_SECONDS * ONE_SECOND_MS
const PASSWORD_RESET_GENERIC_MESSAGE = 'If this email is registered, a reset link has been sent'
const VERIFICATION_RESEND_GENERIC_MESSAGE =
  'If this email belongs to an account awaiting verification, a new verification link has been sent'
const VERIFICATION_RESEND_COOLDOWN_MS = RESEND_VERIFICATION_COOLDOWN_SECONDS * ONE_SECOND_MS
const EMAIL_VERIFIED_MESSAGE = 'Email verified successfully'
const EMAIL_ALREADY_VERIFIED_MESSAGE = 'Email already verified'
const VERIFICATION_EMAIL_FAILED_EVENT = 'auth_verification_email_failed'
const VERIFICATION_RESEND_FAILED_EVENT = 'auth_verification_resend_failed'
const PASSWORD_RESET_EMAIL_FAILED_EVENT = 'auth_password_reset_email_failed'
const PASSWORD_RESET_FAILED_EVENT = 'auth_password_reset_failed'

export async function registerUser(
  input: RegisterRequestParsed,
  emailLocale: Locale,
  avatarBuffer: Buffer | null = null,
): Promise<ServiceResult<RegisterResponseParsed>> {
  if (await isEmailAlreadyTaken(input.email)) {
    return serviceError(ErrorCode.CONFLICT)
  }

  const emailVerifyToken = randomUUID()
  const registration = await createAccountWithSession((tx) =>
    insertUser({ ...input, locale: emailLocale }, emailVerifyToken, tx),
  )
  if ('errorCode' in registration) return serviceError(registration.errorCode)

  sendVerificationEmail(registration.user, emailVerifyToken, emailLocale)

  const finalUser = await maybeAttachAvatar(registration.user, avatarBuffer)
  if ('errorCode' in finalUser) return serviceError(finalUser.errorCode)

  return {
    data: {
      ...registration.tokens,
      user: toCurrentUserDetail({ ...finalUser.row, avatarImage: finalUser.avatarImage }, []),
    },
    httpStatus: HttpStatus.CREATED,
  }
}

// Account and session commit together: a failed session never leaves an account the client cannot
// sign in to, nor a 409 on its retry. The unique constraints decide whether the email or the
// username is taken, so a signup racing past the email check gets the same answer.
export async function createAccountWithSession(
  insertAccount: (tx: DbTransaction) => Promise<User | undefined>,
): Promise<OpenedSession<User> | { errorCode: ErrorCode }> {
  try {
    const registration = await db.transaction(async (tx) => {
      const createdUser = await insertAccount(tx)
      if (!createdUser) return null
      return openSession(createdUser, tx)
    })
    return registration ?? { errorCode: ErrorCode.USER_CREATION_FAILED }
  } catch (error: unknown) {
    const errorCode = findUserUniqueErrorCode(error)
    if (errorCode === null) throw error
    return { errorCode }
  }
}

interface AvatarAttachOutcome {
  row: User
  avatarImage: Image | null
}

export async function maybeAttachAvatar(
  createdUser: User,
  avatarBuffer: Buffer | null,
): Promise<AvatarAttachOutcome | { errorCode: ErrorCode }> {
  const imageOutcome = await processOptionalImage(avatarBuffer, createdUser.id)
  if ('errorCode' in imageOutcome) return { errorCode: imageOutcome.errorCode }
  if (!imageOutcome.image) return { row: createdUser, avatarImage: null }

  const avatarImageId = imageOutcome.image.id
  const updated = await runWithImageRollback(avatarImageId, 'auth.register_avatar', () =>
    updateUserProfile(createdUser.id, { avatarImageId }),
  )
  if (!updated) return { errorCode: ErrorCode.USER_UPDATE_FAILED }
  return { row: updated, avatarImage: imageOutcome.image }
}

export async function verifyEmail(
  input: VerifyEmailRequestParsed,
): Promise<ServiceResult<VerifyEmailResponseParsed>> {
  const token = await findLiveUserTokenWithUser(
    UserTokenTypes.EMAIL_VERIFICATION,
    hashSha256Hex(input.token),
    new Date(),
  )

  if (!token || !isActiveAccount(token.user)) {
    return serviceError(ErrorCode.BAD_REQUEST)
  }

  const { user } = token
  const isNewlyVerified = user.emailVerifiedAt === null && (await markEmailAsVerified(user.id))

  return {
    data: {
      message: isNewlyVerified ? EMAIL_VERIFIED_MESSAGE : EMAIL_ALREADY_VERIFIED_MESSAGE,
      userId: user.id,
      alreadyVerified: !isNewlyVerified,
    },
    httpStatus: HttpStatus.OK,
  }
}

export async function resendVerificationEmail(
  input: ResendVerificationRequestParsed,
  emailLocale: Locale,
): Promise<ServiceResult<ResendVerificationResponseParsed & { emailVerifyToken?: string }>> {
  const rawToken = randomUUID()
  const verificationResend = issueVerificationResend(input.email, rawToken, emailLocale)

  if (env.NODE_ENV === NodeEnvs.PRODUCTION) {
    return { data: { message: VERIFICATION_RESEND_GENERIC_MESSAGE }, httpStatus: HttpStatus.OK }
  }

  // Outside production the token is returned: it must be stored before the client can use it
  if (!(await verificationResend)) {
    return { data: { message: VERIFICATION_RESEND_GENERIC_MESSAGE }, httpStatus: HttpStatus.OK }
  }
  return {
    data: { message: VERIFICATION_RESEND_GENERIC_MESSAGE, emailVerifyToken: rawToken },
    httpStatus: HttpStatus.OK,
  }
}

// browserLocale (null when the Accept-Language matches no supported locale) becomes the account
// locale of a user who never chose one, so their emails stop defaulting to French.
export async function loginUser(
  input: LoginRequestParsed,
  browserLocale: Locale | null,
): Promise<ServiceResult<LoginResponseParsed>> {
  const user = await findUserByEmail(input.email)

  if (!user || (await isPasswordInvalid(input.password, user.passwordHash))) {
    return serviceError(ErrorCode.UNAUTHORIZED)
  }

  const sessionDenial = resolveSessionDenial(user)
  if (sessionDenial) {
    return serviceError(sessionDenial)
  }

  const sessionUser = await adoptBrowserLocale(user, browserLocale)
  const session = await openSession(sessionUser)
  return {
    data: { ...session.tokens, user: await loadCurrentUserDetail(session.user) },
    httpStatus: HttpStatus.OK,
  }
}

export async function adoptBrowserLocale<UserRow extends User>(
  user: UserRow,
  browserLocale: Locale | null,
): Promise<UserRow> {
  if (user.locale !== null || browserLocale === null) return user
  await setUserLocaleIfUnset(user.id, browserLocale)
  return { ...user, locale: browserLocale }
}

export async function refreshAccessToken(
  rawToken: string,
): Promise<ServiceResult<RefreshResponseParsed>> {
  const tokenHash = hashSha256Hex(rawToken)
  const existingToken = await findRefreshTokenByHash(tokenHash)

  if (!existingToken || existingToken.revokedAt || existingToken.expiresAt < new Date()) {
    return serviceError(ErrorCode.INVALID_REFRESH_TOKEN)
  }

  const user = await findUserById(existingToken.userId)

  if (!user || user.deletedAt) {
    return serviceError(ErrorCode.INVALID_REFRESH_TOKEN)
  }

  const sessionDenial = resolveSessionDenial(user)
  if (sessionDenial) {
    return serviceError(sessionDenial)
  }

  const { token, tokenId, expiresAt } = await signJwt(user.id, user.role)
  const newRawRefreshToken = generateRawRefreshToken()

  await rotateRefreshTokenAndIssueAccessToken({
    previousRefreshTokenId: existingToken.id,
    newAccessTokenId: tokenId,
    newAccessTokenExpiresAt: expiresAt,
    newRefreshTokenHash: hashSha256Hex(newRawRefreshToken),
    newRefreshTokenExpiresAt: computeRefreshTokenExpiresAt(),
    userId: user.id,
  })

  return {
    data: { accessToken: token, refreshToken: newRawRefreshToken },
    httpStatus: HttpStatus.OK,
  }
}

// The web app hands this code to the browser extension, which trades it for a session of its own:
// sharing the web app's refresh token would sign one of them out at the next rotation.
export async function createExtensionCode(
  user: User,
): Promise<ServiceResult<ExtensionCodeCreateResponseParsed>> {
  const code = randomBytes(EXTENSION_CODE_BYTE_LENGTH).toString('hex')
  const expiresAt = new Date(Date.now() + EXTENSION_CODE_TTL_MS)
  await insertExtensionCode({ userId: user.id, codeHash: hashSha256Hex(code), expiresAt })
  return { data: { code, expiresAt }, httpStatus: HttpStatus.CREATED }
}

// The code is spent before the account checks: a code refused for a banned account cannot be
// tried again once the ban is lifted.
export async function exchangeExtensionCode(
  input: ExtensionCodeExchangeRequestParsed,
): Promise<ServiceResult<ExtensionCodeExchangeResponseParsed>> {
  const userId = await consumeExtensionCode(hashSha256Hex(input.code), new Date())
  if (!userId) {
    return serviceError(ErrorCode.INVALID_EXTENSION_CODE)
  }

  const user = await findUserByIdWithAvatar(userId)
  if (!user || user.deletedAt) {
    return serviceError(ErrorCode.INVALID_EXTENSION_CODE)
  }

  const sessionDenial = resolveSessionDenial(user)
  if (sessionDenial) {
    return serviceError(sessionDenial)
  }

  const session = await openSession(user)
  return {
    data: { ...session.tokens, user: await loadCurrentUserDetail(session.user) },
    httpStatus: HttpStatus.OK,
  }
}

export async function logoutUser(
  payload: JwtPayload,
  userId: string,
  refreshToken?: string,
): Promise<ServiceResult<LogoutResponseParsed>> {
  if (!payload.tokenId) {
    return serviceError(ErrorCode.LOGOUT_FAILED)
  }

  const refreshTokenHash = refreshToken ? hashSha256Hex(refreshToken) : undefined

  try {
    await revokeTokenAndUpdateActivity(payload.tokenId, userId, refreshTokenHash)
    return { data: { message: 'Logged out successfully' }, httpStatus: HttpStatus.OK }
  } catch {
    return serviceError(ErrorCode.LOGOUT_FAILED)
  }
}

export async function requestPasswordReset(
  input: ForgotPasswordRequestParsed,
  emailLocale: Locale,
): Promise<ServiceResult<ForgotPasswordResponseParsed & { passwordResetToken?: string }>> {
  const user = await findUserByEmail(input.email)

  if (!user || !canResetPassword(user)) {
    return { data: { message: PASSWORD_RESET_GENERIC_MESSAGE }, httpStatus: HttpStatus.OK }
  }

  const rawToken = randomBytes(REFRESH_TOKEN_BYTE_LENGTH).toString('hex')
  const passwordReset = issuePasswordReset(user, rawToken, emailLocale)

  if (env.NODE_ENV === NodeEnvs.PRODUCTION) {
    return { data: { message: PASSWORD_RESET_GENERIC_MESSAGE }, httpStatus: HttpStatus.OK }
  }

  // Outside production the token is returned: it must be stored before the client can use it
  await passwordReset
  return {
    data: { message: PASSWORD_RESET_GENERIC_MESSAGE, passwordResetToken: rawToken },
    httpStatus: HttpStatus.OK,
  }
}

// An account created with an external provider gets its first password this way. An invited account
// has none either, but its invitation link is the same token: a shorter one must not replace it.
function canResetPassword({ passwordHash, activatedAt }: User): boolean {
  return passwordHash !== null || activatedAt !== null
}

export async function resetPassword(
  input: ResetPasswordRequestParsed,
): Promise<ServiceResult<ResetPasswordResponseParsed>> {
  const tokenHash = hashSha256Hex(input.passwordResetToken)
  const token = await findLiveUserTokenWithUser(
    UserTokenTypes.PASSWORD_RESET,
    tokenHash,
    new Date(),
  )
  if (!token) return serviceError(ErrorCode.INVALID_RESET_TOKEN)

  const passwordHash = await hashPassword(input.password)
  const isReset = await applyPasswordResetAndSignOut(token, passwordHash)
  if (!isReset) return serviceError(ErrorCode.INVALID_RESET_TOKEN)

  return { data: { message: 'Password reset successfully' }, httpStatus: HttpStatus.OK }
}

// The link may have been used, replaced or cancelled while the password was hashed: only the request
// that consumes the token stores its password.
function applyPasswordResetAndSignOut(token: UserToken, passwordHash: string): Promise<boolean> {
  return db.transaction(async (tx) => {
    // A new password is how the owner stops an email change they did not ask for
    await cancelEmailChangeRequest(token.userId, tx)
    if (!(await consumeUserToken(token, new Date(), tx))) return false
    await resetUserPassword(token.userId, passwordHash, tx)
    await revokeAllUserSessions(token.userId, tx)
    return true
  })
}

async function isEmailAlreadyTaken(email: string): Promise<boolean> {
  return (await findUserByEmail(email)) !== undefined
}

async function isPasswordInvalid(password: string, hash: string | null): Promise<boolean> {
  return !hash || !(await verifyPassword(password, hash))
}

function sendVerificationEmail(
  { email, username }: Pick<User, 'email' | 'username'>,
  verifyToken: string,
  locale: Locale,
): void {
  sendMailInBackground(VERIFICATION_EMAIL_FAILED_EVENT, () => ({
    to: email,
    ...buildEmailVerificationEmail({
      locale,
      username,
      verifyToken,
      validityHours: env.EMAIL_VERIFY_TOKEN_TTL_HOURS,
    }),
  }))
}

// Never rejects. In production it runs after the response is sent: an account awaiting verification
// answers as fast as an unknown, verified or cooling-down one. Resolves whether a link was sent.
async function issueVerificationResend(
  email: string,
  rawToken: string,
  locale: Locale,
): Promise<boolean> {
  try {
    const lastIssuedBefore = new Date(Date.now() - VERIFICATION_RESEND_COOLDOWN_MS)
    const recipient = await renewEmailVerifyToken(email, rawToken, lastIssuedBefore)
    if (recipient === null) return false
    sendVerificationEmail(recipient, rawToken, locale)
    return true
  } catch (error) {
    logger.error({ event: VERIFICATION_RESEND_FAILED_EVENT, errorName: readErrorName(error) })
    return false
  }
}

// Same precedence as the account status: a banned account is reported as banned even unverified.
// An unverified account opens sessions until its email verification deadline.
export function resolveSessionDenial(user: User): ErrorCode | null {
  if (user.bannedAt) return ErrorCode.ACCOUNT_BANNED
  if (isEmailVerificationOverdue(user, new Date())) return ErrorCode.EMAIL_NOT_VERIFIED
  return null
}

// Never rejects. In production it runs after the response is sent: an existing account answers as
// fast as an unknown address.
async function issuePasswordReset(user: User, rawToken: string, locale: Locale): Promise<void> {
  try {
    await saveUserToken({
      userId: user.id,
      type: UserTokenTypes.PASSWORD_RESET,
      tokenHash: hashSha256Hex(rawToken),
      expiresAt: new Date(Date.now() + PASSWORD_RESET_TOKEN_TTL_HOURS * ONE_HOUR_MS),
    })
    sendMailInBackground(PASSWORD_RESET_EMAIL_FAILED_EVENT, () => ({
      to: user.email,
      ...buildPasswordResetEmail({
        locale,
        username: user.username,
        role: user.role,
        resetToken: rawToken,
        validityHours: PASSWORD_RESET_TOKEN_TTL_HOURS,
      }),
    }))
  } catch (error) {
    logger.error({ event: PASSWORD_RESET_FAILED_EVENT, errorName: readErrorName(error) })
  }
}

export interface OpenedSession<TUser extends User> {
  tokens: RefreshResponseParsed
  user: TUser
}

// The returned user carries the activity just recorded (lastActiveAt, userStatus).
export async function openSession<TUser extends User>(
  user: TUser,
  tx?: DbTransaction,
): Promise<OpenedSession<TUser>> {
  const { token, tokenId, expiresAt } = await signJwt(user.id, user.role)
  const refreshToken = generateRawRefreshToken()
  const updatedUser = await storeSessionAndUpdateActivity(
    user.id,
    {
      accessTokenId: tokenId,
      accessTokenExpiresAt: expiresAt,
      refreshTokenHash: hashSha256Hex(refreshToken),
      refreshTokenExpiresAt: computeRefreshTokenExpiresAt(),
    },
    tx,
  )
  return { tokens: { accessToken: token, refreshToken }, user: { ...user, ...updatedUser } }
}

function generateRawRefreshToken(): string {
  return randomBytes(REFRESH_TOKEN_BYTE_LENGTH).toString('hex')
}

function computeRefreshTokenExpiresAt(): Date {
  return new Date(Date.now() + env.REFRESH_TOKEN_EXPIRES_IN * 1000)
}
