import { db } from '../../db/client.js'
import { buildPaginatedResponse } from '../../shared/utils/pagination.js'
import { ErrorCode, HttpStatus } from '@keimelion/sdk/enums'
import type { Locale } from '@keimelion/sdk/enums'
import type {
  PaginatedResponse,
  UsersChangePasswordRequestParsed,
  UsersExportQueryParsed,
  UsersListReservationsQueryParsed,
} from '@keimelion/sdk/schemas'
import { UserTokenTypes } from '../../shared/enums/user-token-type.js'
import { serviceError } from '../../shared/utils/response.js'
import { pickDefined } from '../../shared/utils/partial-update.js'
import { hashPassword, verifyPassword } from '../../shared/utils/hash.js'
import {
  findUserById,
  findUserByIdWithAvatar,
  anonymizeUser,
  updatePasswordHash,
  insertDeletionAudit,
} from '../../db/entities/users/users.repository.js'
import {
  deleteUserToken,
  deleteUserTokensOfEveryType,
} from '../../db/entities/user-tokens/user-tokens.repository.js'
import { cancelEmailChangeRequest } from '../../db/entities/email-change-requests/email-change-requests.repository.js'
import { revokeAllUserSessions } from '../../shared/db/user-sessions.js'
import { deleteUserExternalAccounts } from '../../db/entities/external-accounts/external-accounts.repository.js'
import { deleteReservationDigestsByUserId } from '../../db/entities/reservation-digests/reservation-digests.repository.js'
import {
  cleanupReplacedImage,
  processOptionalImage,
  resolveCurrentImage,
  runWithImageRollback,
} from '../uploads/images.service.js'
import {
  findFeedbackByUser,
  findImagesByUploaderForExport,
  findItemContributionsByUser,
  findItemsByCreator,
  findItemSourcesByCreator,
  findListInvitesForExport,
  findListItemsForExport,
  findListsOwnedByForExport,
  findListTagsForOwner,
  findListUsersForExport,
  findReportsByUser,
  findReservationDigestsForExport,
  findExternalAccountsForExport,
  findReservationsForExport,
  findTagsCreatedByUser,
} from './export/rgpd-export.repository.js'
import {
  countMyReservations,
  findMyReservationsPaged,
  updateUserProfile,
} from './users.repository.js'
import type { UpdateUserProfileFields } from './users.repository.js'
import { findUserUniqueErrorCode } from '../../db/entities/users/users.unique-violations.js'
import { loadCurrentUserDetail } from './current-user.js'
import { toUserDetail } from '../../shared/types/user.js'
import { toFeedbackDetail } from '../../shared/types/feedback.js'
import { toItemDetail } from '../../shared/types/item.js'
import { toTagDetail } from '../../shared/types/tag.js'
import { toImageDetail } from '../uploads/images.mapper.js'
import { buildExportZipStream } from './export/csv-archive-writer.js'
import {
  EXPORT_ENTITY_REGISTRY,
  toExportItemContributionRow,
  toExportItemSourceRow,
  toExportListInviteRow,
  toExportListItemRow,
  toExportListRow,
  toExportListTagRow,
  toExportListUserRow,
  toExportReportRow,
  toExportReservationDigestRow,
} from './export/export-entities.js'
import { toReservationProfileEntry } from '../reservations/reservations.types.js'
import type { ReservationProfileEntry } from '../reservations/reservations.types.js'
import type { CurrentUserDetail, UserWrite } from '../../shared/types/user.js'
import type { User } from '../../db/entities/users/users.schema.js'
import type { ServiceResult } from '../../shared/types/service.js'
import type { PartialWrite } from '../../shared/types/api.js'

export interface UpdateUserProfileInput extends PartialWrite<UserWrite> {
  avatarBuffer: Buffer | null
  clearAvatar: boolean
}

const EXPORT_JSON_CONTENT_TYPE = 'application/json; charset=utf-8'
const EXPORT_ZIP_CONTENT_TYPE = 'application/zip'
const EXPORT_ZIP_FILENAME = 'keimelion-export.zip'
const EXPORT_JSON_FILENAME = 'keimelion-export.json'

interface JsonExportResult {
  kind: 'json'
  payload: Record<string, unknown>
  contentType: string
  filename: string
}

interface ZipExportResult {
  kind: 'zip'
  stream: ReadableStream<Uint8Array>
  contentType: string
  filename: string
}

export type ExportResult = JsonExportResult | ZipExportResult

export async function getProfile(
  userId: string,
): Promise<ServiceResult<{ user: CurrentUserDetail }>> {
  const user = await findUserByIdWithAvatar(userId)

  if (!user) {
    return serviceError(ErrorCode.NOT_FOUND)
  }

  return { data: { user: await loadCurrentUserDetail(user) }, httpStatus: HttpStatus.OK }
}

export async function updateProfile(
  userId: string,
  input: UpdateUserProfileInput,
): Promise<ServiceResult<{ user: CurrentUserDetail }>> {
  const { avatarBuffer, clearAvatar, ...rest } = input
  const fieldPatch = pickDefined(rest)

  if (avatarBuffer && clearAvatar) {
    return serviceError(ErrorCode.IMAGE_AND_CLEAR_CONFLICT)
  }

  const previous = await findUserByIdWithAvatar(userId)
  const previousAvatarImageId = previous?.avatarImageId ?? null

  const imageOutcome = await processOptionalImage(avatarBuffer, userId)
  if ('errorCode' in imageOutcome) return serviceError(imageOutcome.errorCode)
  const newImageId = imageOutcome.image?.id ?? null

  const patch = buildAvatarPatch(fieldPatch, newImageId, clearAvatar)
  if (Object.keys(patch).length === 0) {
    return serviceError(ErrorCode.NO_FIELDS_TO_UPDATE)
  }

  const updatedUser = await updateProfileRow(userId, patch, newImageId)
  if ('errorCode' in updatedUser) return serviceError(updatedUser.errorCode)

  await cleanupReplacedImage(
    previousAvatarImageId,
    updatedUser.avatarImageId ?? null,
    'user.update_profile',
  )
  if (previous?.isGiftReservedEmailOptedIn === false && updatedUser.isGiftReservedEmailOptedIn) {
    await deleteReservationDigestsByUserId(userId)
  }

  return {
    data: {
      user: await loadCurrentUserDetail({
        ...updatedUser,
        avatarImage: resolveCurrentImage(
          updatedUser.avatarImageId,
          imageOutcome.image,
          previous?.avatarImage ?? null,
        ),
      }),
    },
    httpStatus: HttpStatus.OK,
  }
}

// Another account may hold the username: the unique constraint answers USERNAME_TAKEN.
async function updateProfileRow(
  userId: string,
  patch: UpdateUserProfileFields,
  newImageId: string | null,
): Promise<User | { errorCode: ErrorCode }> {
  try {
    const updatedUser = await runWithImageRollback(newImageId, 'user.update_profile', () =>
      updateUserProfile(userId, patch),
    )
    return updatedUser ?? { errorCode: ErrorCode.USER_UPDATE_FAILED }
  } catch (error: unknown) {
    const errorCode = findUserUniqueErrorCode(error)
    if (errorCode === null) throw error
    return { errorCode }
  }
}

function buildAvatarPatch(
  fieldPatch: Partial<UserWrite>,
  newImageId: string | null,
  clearAvatar: boolean,
): Record<string, unknown> {
  const patch: Record<string, unknown> = { ...fieldPatch }
  if (newImageId !== null) {
    patch.avatarImageId = newImageId
  } else if (clearAvatar) {
    patch.avatarImageId = null
  }
  return patch
}

export async function deleteAccount(
  userId: string,
  originalEmail: string,
): Promise<ServiceResult<{ message: string }>> {
  const anonymizedEmail = `deleted_${userId}@deleted.keimelion.fr`

  await db.transaction(async (tx) => {
    await cancelEmailChangeRequest(userId, tx)
    await anonymizeUser(tx, userId, anonymizedEmail)
    await deleteUserTokensOfEveryType(userId, tx)
    await deleteUserExternalAccounts(userId, tx)
    await insertDeletionAudit(tx, {
      userId,
      email: originalEmail,
      deletedAt: new Date(),
      reason: 'user_request',
    })
    await revokeAllUserSessions(userId, tx)
  })

  return { data: { message: 'Account deleted successfully' }, httpStatus: HttpStatus.OK }
}

export async function changePassword(
  userId: string,
  input: UsersChangePasswordRequestParsed,
): Promise<ServiceResult<{ message: string }>> {
  const user = await findUserById(userId)

  if (!user) {
    return serviceError(ErrorCode.NOT_FOUND)
  }

  if (!user.passwordHash) {
    return serviceError(ErrorCode.INVALID_OPERATION)
  }

  const isCurrentPasswordValid = await verifyPassword(input.currentPassword, user.passwordHash)

  if (!isCurrentPasswordValid) {
    return serviceError(ErrorCode.INVALID_CREDENTIALS)
  }

  const newPasswordHash = await hashPassword(input.newPassword)

  await db.transaction(async (tx) => {
    // A new password is how the owner stops an email change they did not ask for
    await cancelEmailChangeRequest(userId, tx)
    await updatePasswordHash(userId, newPasswordHash, tx)
    await deleteUserToken(userId, UserTokenTypes.PASSWORD_RESET, tx)
    await revokeAllUserSessions(userId, tx)
  })

  return { data: { message: 'Password changed successfully' }, httpStatus: HttpStatus.OK }
}

export async function listMyReservations(
  userId: string,
  input: UsersListReservationsQueryParsed,
  locale: Locale,
): Promise<ServiceResult<PaginatedResponse<ReservationProfileEntry>>> {
  const [rows, total] = await Promise.all([
    findMyReservationsPaged(userId, input, input.sort),
    countMyReservations(userId),
  ])

  return {
    data: buildPaginatedResponse(
      rows.map((row) => toReservationProfileEntry(row, locale)),
      input,
      total,
    ),
    httpStatus: HttpStatus.OK,
  }
}

export async function exportUserData(
  userId: string,
  format: UsersExportQueryParsed['format'],
): Promise<ExportResult> {
  if (format === 'csv') {
    const zipStream = await buildExportZipStream(userId, EXPORT_ENTITY_REGISTRY)
    return {
      kind: 'zip',
      stream: zipStream,
      contentType: EXPORT_ZIP_CONTENT_TYPE,
      filename: EXPORT_ZIP_FILENAME,
    }
  }

  const user = await findUserByIdWithAvatar(userId)
  const profile = user ? toUserDetail(user) : null

  const [
    rawItems,
    rawItemSources,
    rawItemContributions,
    rawListItems,
    rawLists,
    rawTags,
    rawListTags,
    rawListUsers,
    rawListInvites,
    rawFeedback,
    rawReservations,
    rawReservationDigests,
    rawExternalAccounts,
    rawReports,
    rawImages,
  ] = await Promise.all([
    findItemsByCreator(userId),
    findItemSourcesByCreator(userId),
    findItemContributionsByUser(userId),
    findListItemsForExport(userId),
    findListsOwnedByForExport(userId),
    findTagsCreatedByUser(userId),
    findListTagsForOwner(userId),
    findListUsersForExport(userId),
    findListInvitesForExport(userId),
    findFeedbackByUser(userId),
    findReservationsForExport(userId),
    findReservationDigestsForExport(userId),
    findExternalAccountsForExport(userId),
    findReportsByUser(userId),
    findImagesByUploaderForExport(userId),
  ])

  const now = new Date()
  return {
    kind: 'json',
    payload: {
      profile,
      items: rawItems.map(toItemDetail),
      itemSources: rawItemSources.map(toExportItemSourceRow),
      itemContributions: rawItemContributions.map(toExportItemContributionRow),
      listItems: rawListItems.map((row) => toExportListItemRow(row, userId)),
      lists: rawLists.map(toExportListRow),
      tags: rawTags.map(toTagDetail),
      listTags: rawListTags.map(toExportListTagRow),
      listUsers: rawListUsers.map(toExportListUserRow),
      listInvites: rawListInvites.map((row) => toExportListInviteRow(row, now)),
      feedback: rawFeedback.map(toFeedbackDetail),
      reservations: rawReservations,
      reservationDigests: rawReservationDigests.map(toExportReservationDigestRow),
      externalAccounts: rawExternalAccounts,
      reports: rawReports.map(toExportReportRow),
      images: rawImages.map(toImageDetail),
    },
    contentType: EXPORT_JSON_CONTENT_TYPE,
    filename: EXPORT_JSON_FILENAME,
  }
}
