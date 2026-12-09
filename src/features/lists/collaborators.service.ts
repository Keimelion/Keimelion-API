import { randomBytes } from 'crypto'
import { db } from '../../db/client.js'
import { ErrorCode, HttpStatus, InviteStatuses, ListUserRoles } from '@keimelion/sdk/enums'
import { NodeEnvs } from '../../shared/enums/node-env.js'
import { env } from '../../config/env.js'
import { hashSha256Hex } from '../../shared/utils/hash.js'
import { logger } from '../../shared/utils/logger.js'
import { ONE_DAY_MS, ONE_SECOND_MS } from '../../shared/utils/time.js'
import { buildPaginatedResponse } from '../../shared/utils/pagination.js'
import { sendMailInBackground } from '../../shared/mail/mail.background.js'
import { EMAIL_DEFAULT_LOCALE } from '../../shared/mail/mail.locale.js'
import { runWrite } from '../../shared/utils/admin-write.js'
import { isPgUniqueViolation } from '../../shared/db/pg-errors.js'
import { serviceError } from '../../shared/utils/response.js'
import {
  deleteListEditor,
  findActiveEditorForList,
  insertListUser,
} from '../../db/entities/list-users/list-users.repository.js'
import { findUserByIdWithAvatar } from '../../db/entities/users/users.repository.js'
import {
  countActivePendingInvitesForEmail,
  deleteAcceptedListInvitesForUser,
  findExpiredInviteForEmail,
  markExpiredPendingListInvites,
  findActivePendingInvitesForEmail,
  findInviteById,
  findInviteByIdForList,
  findInviteByTokenHash,
  findInviteByTokenHashWithListAndInviter,
  insertListInvite,
  rotateInviteToken,
  transitionPendingInvite,
} from '../../db/entities/list-invites/list-invites.repository.js'
import { findListById } from '../../db/entities/lists/lists.repository.js'
import { toInviteDetail, toReceivedInviteSummary } from '../../shared/types/collaborator.js'
import { buildListInvitationEmail } from './emails/list-invitation.email.js'
import { isListOwner } from '../../shared/types/list.js'
import type { CollaboratorDetail, ReceivedInviteSummary } from '../../shared/types/collaborator.js'
import type { ListInvite } from '../../db/entities/list-invites/list-invites.schema.js'
import type { User } from '../../db/entities/users/users.schema.js'
import type { ListRowWithOwner } from '../../shared/types/list.js'
import type { ServiceResult } from '../../shared/types/service.js'
import { COLLAB_INVITE_RESEND_COOLDOWN_SECONDS } from '@keimelion/sdk/schemas'
import type {
  CollaboratorsAcceptInviteRequestParsed,
  CollaboratorsCreateInviteRequestParsed,
  CollaboratorsDeclineInviteRequestParsed,
  CollaboratorsListInvitesQueryParsed,
  CollaboratorsPreviewInviteRequestParsed,
  PaginatedResponse,
} from '@keimelion/sdk/schemas'

const COLLAB_INVITE_TTL_DAYS = 7
const LIST_INVITATION_EMAIL_FAILED_EVENT = 'list_invitation_email_failed'
const COLLAB_INVITE_RESEND_COOLDOWN_MS = COLLAB_INVITE_RESEND_COOLDOWN_SECONDS * ONE_SECOND_MS

export const COLLAB_INVITE_TTL_MS = COLLAB_INVITE_TTL_DAYS * ONE_DAY_MS

// Raw token sent to the invitee; independent from the stored hash width (SHA256_HEX_LENGTH).
export const INVITE_TOKEN_BYTE_LENGTH = 32

// Thrown from inside the accept transaction to roll both writes back when the TOCTOU-safe
// UPDATE loses the race (status changed or expiry passed between read and write).
class InviteResolvedError extends Error {
  override readonly name = 'InviteResolvedError'
}

type PendingInviteLookup = { invite: ListInvite } | { errorCode: ErrorCode }

export interface CreateInviteResponse {
  invite: CollaboratorDetail
  inviteToken?: string
}

export async function createListInvite(
  list: ListRowWithOwner,
  owner: User,
  input: CollaboratorsCreateInviteRequestParsed,
): Promise<ServiceResult<CreateInviteResponse>> {
  if (input.email === owner.email.toLowerCase()) {
    return serviceError(ErrorCode.COLLAB_SELF_INVITE)
  }

  const existingEditor = await findActiveEditorForList(list.id)
  if (existingEditor) return serviceError(ErrorCode.COLLAB_ALREADY_MEMBER)

  // An invitation past its expiry leaves the pending state (frees the single pending slot) even
  // before the cron job runs. Inviting the same address again reissues its expired invitation.
  await markExpiredPendingListInvites({ listId: list.id })
  const expiredInvite = await findExpiredInviteForEmail(list.id, input.email)
  if (expiredInvite) return reissueInvite(list, owner, expiredInvite.id, HttpStatus.CREATED)

  const { rawToken, tokenHash, expiresAt } = issueInviteToken()

  // Partial unique index uniq_list_invites_pending_per_list catches a concurrent
  // pending-invite via runWrite → CONFLICT; mapped to COLLAB_ALREADY_MEMBER below.
  const outcome = await runWrite(
    () =>
      insertListInvite({
        listId: list.id,
        invitedByUserId: owner.id,
        invitedEmail: input.email,
        inviteTokenHash: tokenHash,
        inviteTokenExpiresAt: expiresAt,
      }),
    { fallbackErrorCode: ErrorCode.INTERNAL_ERROR },
  )
  if ('errorCode' in outcome) {
    if (outcome.errorCode === ErrorCode.CONFLICT)
      return serviceError(ErrorCode.COLLAB_ALREADY_MEMBER)
    return serviceError(outcome.errorCode)
  }

  logInviteCreated(owner.id, list.id, outcome.row.id)
  sendListInvitationEmail({ list, owner, invitedEmail: input.email, inviteToken: rawToken })

  return { data: buildInviteResponse(outcome.row, rawToken), httpStatus: HttpStatus.CREATED }
}

// Only the token hash is stored, so a resend rotates the token: the previous link stops working.
export async function resendListInvite(
  list: ListRowWithOwner,
  owner: User,
  inviteId: string,
): Promise<ServiceResult<CreateInviteResponse>> {
  // An expired invitation can only come back to pending while the list has no editor.
  const existingEditor = await findActiveEditorForList(list.id)
  if (existingEditor) return serviceError(ErrorCode.COLLAB_ALREADY_MEMBER)
  return reissueInvite(list, owner, inviteId, HttpStatus.OK)
}

export async function previewListInvite(
  input: CollaboratorsPreviewInviteRequestParsed,
): Promise<ServiceResult<{ invite: ReceivedInviteSummary }>> {
  const invite = await findInviteByTokenHashWithListAndInviter(hashSha256Hex(input.token))
  if (!invite || invite.list.deletedAt) return serviceError(ErrorCode.COLLAB_INVITE_NOT_FOUND)
  const rejection = findPendingInviteRejection(invite)
  if (rejection) return serviceError(rejection)
  return { data: { invite: toReceivedInviteSummary(invite) }, httpStatus: HttpStatus.OK }
}

export async function listMyListInvites(
  user: User,
  input: CollaboratorsListInvitesQueryParsed,
): Promise<ServiceResult<PaginatedResponse<ReceivedInviteSummary>>> {
  if (!user.emailVerifiedAt) return serviceError(ErrorCode.EMAIL_NOT_VERIFIED)

  const invitedEmail = user.email.toLowerCase()
  const now = new Date()
  const [rows, total] = await Promise.all([
    findActivePendingInvitesForEmail(invitedEmail, input, now),
    countActivePendingInvitesForEmail(invitedEmail, now),
  ])
  return {
    data: buildPaginatedResponse(rows.map(toReceivedInviteSummary), input, total),
    httpStatus: HttpStatus.OK,
  }
}

export async function acceptListInvite(
  acceptor: User,
  input: CollaboratorsAcceptInviteRequestParsed,
): Promise<ServiceResult<{ invite: CollaboratorDetail }>> {
  if (!acceptor.emailVerifiedAt) return serviceError(ErrorCode.EMAIL_NOT_VERIFIED)

  const lookup = await findPendingInviteByToken(input.token)
  if ('errorCode' in lookup) return serviceError(lookup.errorCode)
  if (!isInviteAddressedTo(lookup.invite, acceptor))
    return serviceError(ErrorCode.COLLAB_EMAIL_MISMATCH)
  return acceptPendingInvite(acceptor, lookup.invite)
}

export async function acceptListInviteById(
  acceptor: User,
  inviteId: string,
): Promise<ServiceResult<{ invite: CollaboratorDetail }>> {
  if (!acceptor.emailVerifiedAt) return serviceError(ErrorCode.EMAIL_NOT_VERIFIED)

  const lookup = await findPendingInviteForInvitee(inviteId, acceptor)
  if ('errorCode' in lookup) return serviceError(lookup.errorCode)
  return acceptPendingInvite(acceptor, lookup.invite)
}

export async function declineListInvite(
  input: CollaboratorsDeclineInviteRequestParsed,
): Promise<ServiceResult<null>> {
  const lookup = await findPendingInviteByToken(input.token)
  if ('errorCode' in lookup) return serviceError(lookup.errorCode)
  return declinePendingInvite(lookup.invite)
}

export async function declineListInviteById(
  invitee: User,
  inviteId: string,
): Promise<ServiceResult<null>> {
  if (!invitee.emailVerifiedAt) return serviceError(ErrorCode.EMAIL_NOT_VERIFIED)

  const lookup = await findPendingInviteForInvitee(inviteId, invitee)
  if ('errorCode' in lookup) return serviceError(lookup.errorCode)
  return declinePendingInvite(lookup.invite)
}

// No expiry filter: an expired pending invite can still be revoked by the owner.
export async function revokeListInvite(
  ownerId: string,
  listId: string,
  inviteId: string,
): Promise<ServiceResult<null>> {
  const revoked = await transitionPendingInvite(
    inviteId,
    { inviteStatus: InviteStatuses.REVOKED },
    { listId, includeExpired: true },
  )
  if (!revoked) {
    const existingInvite = await findInviteByIdForList(inviteId, listId)
    if (!existingInvite) return serviceError(ErrorCode.COLLAB_INVITE_NOT_FOUND)
    return serviceError(ErrorCode.COLLAB_INVITE_ALREADY_RESOLVED)
  }

  logInviteRevoked(ownerId, listId, inviteId)
  return { data: null, httpStatus: HttpStatus.NO_CONTENT }
}

export async function removeListCollaborator(
  ownerId: string,
  listId: string,
  userId: string,
): Promise<ServiceResult<null>> {
  const removed = await deleteEditorMembership(listId, userId)
  if (!removed) return serviceError(ErrorCode.COLLAB_MEMBER_NOT_FOUND)

  logCollaboratorRemoved(ownerId, listId, userId)
  return { data: null, httpStatus: HttpStatus.NO_CONTENT }
}

export async function leaveList(
  list: ListRowWithOwner,
  userId: string,
): Promise<ServiceResult<null>> {
  if (isListOwner(list.listUsers, userId)) return serviceError(ErrorCode.COLLAB_OWNER_CANNOT_LEAVE)

  // Only reachable when a concurrent remove deleted the membership after the access check.
  const left = await deleteEditorMembership(list.id, userId)
  if (!left) return serviceError(ErrorCode.COLLAB_MEMBER_NOT_FOUND)

  logCollaboratorLeft(userId, list.id)
  return { data: null, httpStatus: HttpStatus.NO_CONTENT }
}

function issueInviteToken(): { rawToken: string; tokenHash: string; expiresAt: Date } {
  const rawToken = randomBytes(INVITE_TOKEN_BYTE_LENGTH).toString('hex')
  return {
    rawToken,
    tokenHash: hashSha256Hex(rawToken),
    expiresAt: new Date(Date.now() + COLLAB_INVITE_TTL_MS),
  }
}

function logInviteCreated(ownerId: string, listId: string, inviteId: string): void {
  logger.info({ ownerId, listId, inviteId }, 'Collaborator invite created')
}

interface ListInvitationDelivery {
  list: ListRowWithOwner
  owner: User
  invitedEmail: string
  inviteToken: string
}

// The invitee's language is unknown: the invitation goes out in the default email locale
function sendListInvitationEmail(delivery: ListInvitationDelivery): void {
  sendMailInBackground(LIST_INVITATION_EMAIL_FAILED_EVENT, () => ({
    to: delivery.invitedEmail,
    ...buildListInvitationEmail({
      locale: EMAIL_DEFAULT_LOCALE,
      inviterName: delivery.owner.username,
      inviterEmail: delivery.owner.email,
      listName: delivery.list.title,
      inviteToken: delivery.inviteToken,
      validityDays: COLLAB_INVITE_TTL_DAYS,
    }),
  }))
}

function buildInviteResponse(invite: ListInvite, rawToken: string): CreateInviteResponse {
  const response: CreateInviteResponse = { invite: toInviteDetail(invite) }
  if (env.NODE_ENV !== NodeEnvs.PRODUCTION) {
    response.inviteToken = rawToken
  }
  return response
}

async function reissueInvite(
  list: ListRowWithOwner,
  owner: User,
  inviteId: string,
  httpStatus: HttpStatus,
): Promise<ServiceResult<CreateInviteResponse>> {
  const now = new Date()
  const { rawToken, tokenHash, expiresAt } = issueInviteToken()
  const rotation = await rotateInviteTokenOrSlotTaken(
    inviteId,
    list.id,
    { tokenHash, expiresAt },
    now,
  )
  if (rotation === 'slot-taken') return serviceError(ErrorCode.COLLAB_ALREADY_MEMBER)
  if (!rotation) return explainRejectedResend(inviteId, list.id, now)

  logInviteResent(owner.id, list.id, rotation.id)
  sendListInvitationEmail({
    list,
    owner,
    invitedEmail: rotation.invitedEmail,
    inviteToken: rawToken,
  })
  return { data: buildInviteResponse(rotation, rawToken), httpStatus }
}

// The partial unique index allows one pending invitation per list: bringing an expired one back
// while another is pending violates it.
async function rotateInviteTokenOrSlotTaken(
  inviteId: string,
  listId: string,
  token: { tokenHash: string; expiresAt: Date },
  now: Date,
): Promise<ListInvite | undefined | 'slot-taken'> {
  try {
    return await rotateInviteToken(
      inviteId,
      listId,
      { inviteTokenHash: token.tokenHash, inviteTokenExpiresAt: token.expiresAt },
      { now, lastSentBefore: new Date(now.getTime() - COLLAB_INVITE_RESEND_COOLDOWN_MS) },
    )
  } catch (error) {
    if (isPgUniqueViolation(error)) return 'slot-taken'
    throw error
  }
}

async function explainRejectedResend(
  inviteId: string,
  listId: string,
  now: Date,
): Promise<ServiceResult<CreateInviteResponse>> {
  const invite = await findInviteByIdForList(inviteId, listId)
  if (!invite) return serviceError(ErrorCode.COLLAB_INVITE_NOT_FOUND)
  if (invite.inviteStatus !== InviteStatuses.PENDING)
    return serviceError(ErrorCode.COLLAB_INVITE_ALREADY_RESOLVED)
  const nextResendAt = invite.updatedAt.getTime() + COLLAB_INVITE_RESEND_COOLDOWN_MS
  const retryAfterSeconds = Math.max(1, Math.ceil((nextResendAt - now.getTime()) / ONE_SECOND_MS))
  return serviceError(ErrorCode.COLLAB_INVITE_RESEND_TOO_SOON, { retryAfterSeconds })
}

function logInviteResent(ownerId: string, listId: string, inviteId: string): void {
  logger.info({ ownerId, listId, inviteId }, 'Collaborator invite resent')
}

// The accepted invite row goes with the membership (GDPR minimisation): once the editor is
// removed or leaves, it only retains the invitee's email.
function deleteEditorMembership(listId: string, userId: string): Promise<boolean> {
  return db.transaction(async (tx) => {
    const removed = await deleteListEditor(listId, userId, tx)
    if (!removed) return false
    await deleteAcceptedListInvitesForUser(listId, userId, tx)
    return true
  })
}

async function findPendingInviteByToken(token: string): Promise<PendingInviteLookup> {
  const invite = await findInviteByTokenHash(hashSha256Hex(token))
  if (!invite) return { errorCode: ErrorCode.COLLAB_INVITE_NOT_FOUND }
  const rejection = findPendingInviteRejection(invite)
  if (rejection) return { errorCode: rejection }
  return { invite }
}

function findPendingInviteRejection(invite: ListInvite): ErrorCode | null {
  if (invite.inviteStatus === InviteStatuses.EXPIRED) return ErrorCode.COLLAB_INVITE_EXPIRED
  if (invite.inviteStatus !== InviteStatuses.PENDING)
    return ErrorCode.COLLAB_INVITE_ALREADY_RESOLVED
  if (invite.inviteTokenExpiresAt.getTime() <= Date.now()) return ErrorCode.COLLAB_INVITE_EXPIRED
  return null
}

function isInviteAddressedTo(invite: ListInvite, user: User): boolean {
  return invite.invitedEmail.toLowerCase() === user.email.toLowerCase()
}

// An invitation addressed to someone else answers like an unknown id: its existence and state
// stay hidden from other accounts.
async function findPendingInviteForInvitee(
  inviteId: string,
  invitee: User,
): Promise<PendingInviteLookup> {
  const invite = await findInviteById(inviteId)
  if (!invite || !isInviteAddressedTo(invite, invitee))
    return { errorCode: ErrorCode.COLLAB_INVITE_NOT_FOUND }
  const rejection = findPendingInviteRejection(invite)
  if (rejection) return { errorCode: rejection }
  return { invite }
}

// transitionPendingInvite's WHERE filters on status='pending' AND expiry > now, so a
// concurrent accept/decline/revoke/expiry returns undefined. Throwing InviteResolvedError
// inside the transaction rolls both writes back; the outer catch maps it to
// COLLAB_INVITE_ALREADY_RESOLVED rather than a generic fallback error.
async function acceptPendingInvite(
  acceptor: User,
  invite: ListInvite,
): Promise<ServiceResult<{ invite: CollaboratorDetail }>> {
  const list = await findListById(invite.listId)
  if (!list) return serviceError(ErrorCode.COLLAB_INVITE_NOT_FOUND)

  let acceptedInvite
  try {
    acceptedInvite = await db.transaction(async (tx) => {
      const acceptedAt = new Date()
      const updated = await transitionPendingInvite(
        invite.id,
        { inviteStatus: InviteStatuses.ACCEPTED, acceptedByUserId: acceptor.id, acceptedAt },
        { unexpiredAt: acceptedAt, tx },
      )
      if (!updated) throw new InviteResolvedError('Invite was resolved or expired')
      const membership = await insertListUser(invite.listId, acceptor.id, ListUserRoles.EDITOR, tx)
      if (!membership) throw new Error('Editor list_users insert returned no row')
      return updated
    })
  } catch (error) {
    if (error instanceof InviteResolvedError) {
      return serviceError(ErrorCode.COLLAB_INVITE_ALREADY_RESOLVED)
    }
    if (isPgUniqueViolation(error)) return serviceError(ErrorCode.COLLAB_ALREADY_MEMBER)
    logger.error({ error, inviteId: invite.id }, 'Collaborator invite accept failed')
    return serviceError(ErrorCode.INTERNAL_ERROR)
  }

  logInviteAccepted(acceptor.id, invite.listId, invite.id)

  const acceptorWithAvatar = (await findUserByIdWithAvatar(acceptor.id)) ?? null
  return {
    data: { invite: toInviteDetail(acceptedInvite, acceptorWithAvatar) },
    httpStatus: HttpStatus.OK,
  }
}

async function declinePendingInvite(invite: ListInvite): Promise<ServiceResult<null>> {
  const declined = await transitionPendingInvite(
    invite.id,
    { inviteStatus: InviteStatuses.DECLINED },
    { unexpiredAt: new Date() },
  )
  if (!declined) return serviceError(ErrorCode.COLLAB_INVITE_ALREADY_RESOLVED)

  logInviteDeclined(declined.listId, declined.id)
  return { data: null, httpStatus: HttpStatus.NO_CONTENT }
}

function logInviteAccepted(acceptorId: string, listId: string, inviteId: string): void {
  logger.info({ acceptorId, listId, inviteId }, 'Collaborator invite accepted')
}

function logInviteDeclined(listId: string, inviteId: string): void {
  logger.info({ listId, inviteId }, 'Collaborator invite declined')
}

function logInviteRevoked(ownerId: string, listId: string, inviteId: string): void {
  logger.info({ ownerId, listId, inviteId }, 'Collaborator invite revoked')
}

function logCollaboratorRemoved(ownerId: string, listId: string, editorId: string): void {
  logger.info({ ownerId, listId, editorId }, 'Collaborator removed from list')
}

function logCollaboratorLeft(editorId: string, listId: string): void {
  logger.info({ editorId, listId }, 'Collaborator left list')
}
