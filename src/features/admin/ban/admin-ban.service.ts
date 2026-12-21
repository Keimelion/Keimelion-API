import { ErrorCode, HttpStatus } from '@keimelion/sdk/enums'
import type {
  AdminUsersBanResponseParsed,
  AdminUsersUnbanResponseParsed,
} from '@keimelion/sdk/schemas'
import { findUserByIdWithAvatar } from '../../../db/entities/users/users.repository.js'
import { countReservationsForUser } from '../../../db/entities/reservations/reservations.repository.js'
import { runWrite } from '../../../shared/utils/admin-write.js'
import { logger } from '../../../shared/utils/logger.js'
import { serviceError } from '../../../shared/utils/response.js'
import { isStaffRole } from '../../../shared/utils/staff-role.js'
import { AdminAction } from '../admin.enums.js'
import { toAdminUser } from '../users/admin-users.mapper.js'
import { banUserById, unbanUserById } from './admin-ban.repository.js'
import type { ServiceResult } from '../../../shared/types/service.js'

// Sessions are not revoked: the auth middleware and the token refresh already refuse a banned
// account, with ACCOUNT_BANNED, which a revoked refresh token would hide from the user.
export async function banUser(
  actorId: string,
  targetUserId: string,
  reason: string,
): Promise<ServiceResult<AdminUsersBanResponseParsed>> {
  if (targetUserId === actorId) return serviceError(ErrorCode.FORBIDDEN)

  const targetUser = await findUserByIdWithAvatar(targetUserId)

  if (!targetUser || targetUser.deletedAt) return serviceError(ErrorCode.NOT_FOUND)
  if (isStaffRole(targetUser.role)) return serviceError(ErrorCode.FORBIDDEN)

  const outcome = await runWrite(() => banUserById(targetUserId, reason), {
    fallbackErrorCode: ErrorCode.USER_BAN_FAILED,
  })

  if ('errorCode' in outcome) return serviceError(outcome.errorCode)

  // The reason may hold personal data: it is never logged
  logger.info({ adminId: actorId, targetUserId, action: AdminAction.BAN_USER })

  const reservationsCount = await countReservationsForUser(targetUserId)
  const user = toAdminUser(
    { ...outcome.row, avatarImage: targetUser.avatarImage },
    reservationsCount,
  )

  return { data: { user }, httpStatus: HttpStatus.OK }
}

export async function unbanUser(
  actorId: string,
  targetUserId: string,
): Promise<ServiceResult<AdminUsersUnbanResponseParsed>> {
  if (targetUserId === actorId) return serviceError(ErrorCode.FORBIDDEN)

  const targetUser = await findUserByIdWithAvatar(targetUserId)

  if (!targetUser || targetUser.deletedAt) return serviceError(ErrorCode.NOT_FOUND)

  const outcome = await runWrite(() => unbanUserById(targetUserId), {
    fallbackErrorCode: ErrorCode.USER_UNBAN_FAILED,
  })

  if ('errorCode' in outcome) return serviceError(outcome.errorCode)

  logger.info({ adminId: actorId, targetUserId, action: AdminAction.UNBAN_USER })

  const reservationsCount = await countReservationsForUser(targetUserId)
  const user = toAdminUser(
    { ...outcome.row, avatarImage: targetUser.avatarImage },
    reservationsCount,
  )

  return { data: { user }, httpStatus: HttpStatus.OK }
}
