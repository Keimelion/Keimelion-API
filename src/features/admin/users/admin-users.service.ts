import { randomBytes } from 'crypto'
import { db } from '../../../db/client.js'
import { env } from '../../../config/env.js'
import { buildPaginatedResponse } from '../../../shared/utils/pagination.js'
import { ErrorCode, HttpStatus, UserRoles } from '@keimelion/sdk/enums'
import type { UserRole } from '@keimelion/sdk/enums'
import type {
  AdminUsersCreateRequestParsed,
  AdminUsersCreateResponseParsed,
  AdminUsersResendInvitationResponseParsed,
  AdminUsersUpdateRequestParsed,
  AdminUsersVerifyEmailResponseParsed,
  PaginatedResponse,
} from '@keimelion/sdk/schemas'
import { NodeEnvs } from '../../../shared/enums/node-env.js'
import { sendMailInBackground } from '../../../shared/mail/mail.background.js'
import { EMAIL_DEFAULT_LOCALE } from '../../../shared/mail/mail.locale.js'
import { serviceError } from '../../../shared/utils/response.js'
import { logger } from '../../../shared/utils/logger.js'
import { ONE_HOUR_MS } from '../../../shared/utils/time.js'
import { hashPassword, hashSha256Hex } from '../../../shared/utils/hash.js'
import { pickDefined } from '../../../shared/utils/partial-update.js'
import { runWrite } from '../../../shared/utils/admin-write.js'
import { isStaffRole } from '../../../shared/utils/staff-role.js'
import {
  findAllUsers,
  countUsers,
  adminUpdateUser,
  adminInsertUser,
  adminMarkEmailAsVerified,
  renewInvitationToken,
} from './admin-users.repository.js'
import {
  findUserById,
  findUserByIdWithAvatar,
  softDeleteUser,
} from '../../../db/entities/users/users.repository.js'
import { deleteUserTokensOfEveryType } from '../../../db/entities/user-tokens/user-tokens.repository.js'
import { cancelEmailChangeRequest } from '../../../db/entities/email-change-requests/email-change-requests.repository.js'
import { revokeAllUserSessions } from '../../../shared/db/user-sessions.js'
import { unpublishListsOwnedBy } from '../../../db/entities/lists/lists.repository.js'
import { cleanupReplacedImage } from '../../uploads/images.service.js'
import { toAdminUser } from './admin-users.mapper.js'
import { buildStaffInvitationEmail } from './emails/staff-invitation.email.js'
import { buildUserInvitationEmail } from './emails/user-invitation.email.js'
import {
  countReservationsByUserIds,
  countReservationsForUser,
} from '../../../db/entities/reservations/reservations.repository.js'
import { AdminAction } from '../admin.enums.js'
import type { AdminUser } from './admin-users.mapper.js'
import type { User } from '../../../db/entities/users/users.schema.js'
import type { ServiceResult } from '../../../shared/types/service.js'
import type { RenderedEmail } from '../../../shared/mail/shell/email-shell.js'
import type { ListUsersInput } from './endpoints/list-users.js'

const INVITATION_VALIDITY_HOURS = 24
const PASSWORD_RESET_TOKEN_BYTE_LENGTH = 32
const INVITATION_EMAIL_FAILED_EVENT = 'admin_invitation_email_failed'

interface InvitationToken {
  rawToken: string
  tokenHash: string
  expiresAt: Date
}

interface InvitationRecipient {
  email: string
  username: string | null
  role: UserRole
}

// Outside production the raw token is returned so the set-password flow can be tested end to end
interface DevPasswordResetToken {
  passwordResetToken?: string
}

export async function createUser(
  adminId: string,
  input: AdminUsersCreateRequestParsed,
): Promise<ServiceResult<AdminUsersCreateResponseParsed & DevPasswordResetToken>> {
  const invitationToken = generateInvitationToken()
  const rawPassword = randomBytes(PASSWORD_RESET_TOKEN_BYTE_LENGTH).toString('hex')
  const passwordHash = await hashPassword(rawPassword)

  const outcome = await runWrite(
    () =>
      adminInsertUser({
        email: input.email,
        username: input.username,
        passwordHash,
        role: input.role,
        invitationToken,
      }),
    { fallbackErrorCode: ErrorCode.USER_CREATION_FAILED },
  )

  if ('errorCode' in outcome) return serviceError(outcome.errorCode)

  const createdUser = toAdminUser({ ...outcome.row, avatarImage: null }, 0)

  logAdminUserCreation(adminId, createdUser.id, input.role)
  sendInvitationEmail(input, invitationToken.rawToken)

  return {
    data: { user: createdUser, ...exposeTokenOutsideProduction(invitationToken.rawToken) },
    httpStatus: HttpStatus.CREATED,
  }
}

export async function resendInvitation(
  adminId: string,
  targetUserId: string,
): Promise<ServiceResult<AdminUsersResendInvitationResponseParsed & DevPasswordResetToken>> {
  const targetUser = await findUserByIdWithAvatar(targetUserId)

  if (!targetUser) return serviceError(ErrorCode.NOT_FOUND)

  const invitationToken = generateInvitationToken()
  const isRenewed = await renewInvitationToken(targetUserId, invitationToken)

  if (!isRenewed) return serviceError(ErrorCode.STAFF_INVITATION_NOT_PENDING)

  logger.warn({
    adminId,
    targetUserId,
    action: AdminAction.RESEND_INVITATION,
    role: targetUser.role,
  })
  sendInvitationEmail(targetUser, invitationToken.rawToken)

  // An invited account never signed in: it holds no reservation
  const user = toAdminUser(targetUser, 0)

  return {
    data: { user, ...exposeTokenOutsideProduction(invitationToken.rawToken) },
    httpStatus: HttpStatus.OK,
  }
}

export async function listUsers(
  input: ListUsersInput,
): Promise<ServiceResult<PaginatedResponse<AdminUser>>> {
  const [userRows, total] = await Promise.all([findAllUsers(input, input), countUsers(input)])
  const countByUserId = await countReservationsByUserIds(userRows.map((row) => row.id))

  return {
    data: buildPaginatedResponse(
      userRows.map((row) => toAdminUser(row, countByUserId.get(row.id) ?? 0)),
      input,
      total,
    ),
    httpStatus: HttpStatus.OK,
  }
}

export async function getUserById(id: string): Promise<ServiceResult<{ user: AdminUser }>> {
  const user = await findUserByIdWithAvatar(id)

  if (!user) {
    return serviceError(ErrorCode.NOT_FOUND)
  }

  const reservationsCount = await countReservationsForUser(id)
  return { data: { user: toAdminUser(user, reservationsCount) }, httpStatus: HttpStatus.OK }
}

export async function updateUser(
  adminId: string,
  targetUserId: string,
  input: AdminUsersUpdateRequestParsed,
): Promise<ServiceResult<{ user: AdminUser }>> {
  if (targetUserId === adminId) {
    return serviceError(ErrorCode.FORBIDDEN)
  }

  const { clearAvatar, ...fields } = input
  const patch = { ...pickDefined(fields), ...(clearAvatar && { avatarImageId: null }) }
  if (Object.keys(patch).length === 0) return serviceError(ErrorCode.NO_FIELDS_TO_UPDATE)

  const targetUser = await findUserByIdWithAvatar(targetUserId)

  if (!targetUser) {
    return serviceError(ErrorCode.NOT_FOUND)
  }

  const shouldRevoke = input.role !== undefined && input.role !== targetUser.role
  // Only a creator's lists can be inspiration lists: leaving the role unpublishes them.
  const shouldUnpublishLists = shouldRevoke && input.role !== UserRoles.CREATOR

  let updatedRow: User | undefined

  await db.transaction(async (tx) => {
    const result = await adminUpdateUser(targetUserId, patch, tx)
    if (!result) return
    updatedRow = result
    if (shouldRevoke) {
      await revokeAllUserSessions(targetUserId, tx)
    }
    if (shouldUnpublishLists) await unpublishListsOwnedBy(targetUserId, tx)
  })

  if (!updatedRow) {
    return serviceError(ErrorCode.USER_UPDATE_FAILED)
  }
  await cleanupReplacedImage(
    targetUser.avatarImageId,
    updatedRow.avatarImageId,
    'admin.update_user',
  )

  const reservationsCount = await countReservationsForUser(targetUserId)
  const avatarImage = updatedRow.avatarImageId === null ? null : targetUser.avatarImage
  const updatedUser = toAdminUser({ ...updatedRow, avatarImage }, reservationsCount)

  logger.info({
    adminId,
    targetUserId,
    action: AdminAction.UPDATE_USER,
    tokensRevoked: shouldRevoke,
    ...(shouldRevoke && { roleChanged: { from: targetUser.role, to: input.role } }),
  })

  return { data: { user: updatedUser }, httpStatus: HttpStatus.OK }
}

export async function verifyUserEmail(
  adminId: string,
  targetUserId: string,
): Promise<ServiceResult<AdminUsersVerifyEmailResponseParsed>> {
  const targetUser = await findUserByIdWithAvatar(targetUserId)

  if (!targetUser) return serviceError(ErrorCode.NOT_FOUND)

  const reservationsCount = await countReservationsForUser(targetUserId)

  if (targetUser.emailVerifiedAt !== null) {
    return { data: { user: toAdminUser(targetUser, reservationsCount) }, httpStatus: HttpStatus.OK }
  }

  const verifiedRow = await adminMarkEmailAsVerified(targetUserId)
  const user = verifiedRow ? { ...verifiedRow, avatarImage: targetUser.avatarImage } : targetUser

  logger.info({ adminId, targetUserId, action: AdminAction.VERIFY_USER_EMAIL })

  return { data: { user: toAdminUser(user, reservationsCount) }, httpStatus: HttpStatus.OK }
}

export async function deleteUser(
  adminId: string,
  targetUserId: string,
): Promise<ServiceResult<{ message: string }>> {
  if (targetUserId === adminId) {
    return serviceError(ErrorCode.FORBIDDEN)
  }

  const targetUser = await findUserById(targetUserId)

  if (!targetUser) {
    return serviceError(ErrorCode.NOT_FOUND)
  }

  const deletedUser = await db.transaction(async (tx) => {
    await cancelEmailChangeRequest(targetUserId, tx)
    const softDeletedUser = await softDeleteUser(targetUserId, tx)
    await deleteUserTokensOfEveryType(targetUserId, tx)
    return softDeletedUser
  })

  if (!deletedUser) {
    return serviceError(ErrorCode.ACCOUNT_DELETION_FAILED)
  }

  logger.info({ adminId, targetUserId, action: AdminAction.DELETE_USER })

  return { data: { message: 'User deleted successfully' }, httpStatus: HttpStatus.OK }
}

// A staff account is a privilege grant: logged as a warning so it stands out
function logAdminUserCreation(adminId: string, targetUserId: string, role: UserRole): void {
  const entry = { adminId, targetUserId, action: AdminAction.CREATE_USER, role }
  if (isStaffRole(role)) {
    logger.warn(entry)
    return
  }
  logger.info(entry)
}

function generateInvitationToken(): InvitationToken {
  const rawToken = randomBytes(PASSWORD_RESET_TOKEN_BYTE_LENGTH).toString('hex')
  return {
    rawToken,
    tokenHash: hashSha256Hex(rawToken),
    expiresAt: new Date(Date.now() + INVITATION_VALIDITY_HOURS * ONE_HOUR_MS),
  }
}

function exposeTokenOutsideProduction(rawToken: string): DevPasswordResetToken {
  return env.NODE_ENV === NodeEnvs.PRODUCTION ? {} : { passwordResetToken: rawToken }
}

// The recipient's language is unknown: the invitation goes out in the default email locale
function sendInvitationEmail(recipient: InvitationRecipient, setPasswordToken: string): void {
  sendMailInBackground(INVITATION_EMAIL_FAILED_EVENT, () => ({
    to: recipient.email,
    ...buildInvitationEmail(recipient, setPasswordToken),
  }))
}

// Staff accounts sign in on the Backoffice, regular accounts on the web app
function buildInvitationEmail(
  recipient: InvitationRecipient,
  setPasswordToken: string,
): RenderedEmail {
  const content = {
    locale: EMAIL_DEFAULT_LOCALE,
    username: recipient.username,
    email: recipient.email,
    setPasswordToken,
    validityHours: INVITATION_VALIDITY_HOURS,
  }
  if (isStaffRole(recipient.role))
    return buildStaffInvitationEmail({ ...content, role: recipient.role })
  return buildUserInvitationEmail(content)
}
