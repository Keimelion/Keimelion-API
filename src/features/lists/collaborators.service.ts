import { randomBytes } from 'crypto'
import { db } from '../../db/client.js'
import type { DbTransaction } from '../../db/client.js'
import { ErrorCode, HttpStatus, InviteStatuses } from '@keimelion/sdk/enums'
import { NodeEnvs } from '../../shared/enums/node-env.js'
import { env } from '../../config/env.js'
import { hashSha256Hex } from '../../shared/utils/hash.js'
import { logger } from '../../shared/utils/logger.js'
import { ONE_DAY_MS, ONE_SECOND_MS } from '../../shared/utils/time.js'
import { buildPaginatedResponse } from '../../shared/utils/pagination.js'
import { sendMailInBackground } from '../../shared/mail/mail.background.js'
import { EMAIL_DEFAULT_LOCALE } from '../../shared/mail/mail.locale.js'
import { isPgUniqueViolation } from '../../shared/db/pg-errors.js'
import { serviceError } from '../../shared/utils/response.js'
import {
  deleteListEditor,
  findActiveEditorForList,
  upsertListEditor,
} from '../../db/entities/list-users/list-users.repository.js'
import { findUserByIdWithAvatar } from '../../db/entities/users/users.repository.js'
import {
  countActivePendingInvitesForEmail,
  deleteAcceptedListInvitesForUser,
  findExpiredInviteForEmail,
  findActivePendingInvitesForEmail,
  hasOtherActivePendingInvite,
  findInviteById,
  findInviteByIdForList,
  findInviteByTokenHash,
  findInviteByTokenHashWithListAndInviter,
  insertListInvite,
  rotateInviteToken,
  transitionPendingInvite,
} from '../../db/entities/list-invites/list-invites.repository.js'
import { findListById, lockList } from '../../db/entities/lists/lists.repository.js'
import {
  resolveInviteStatus,
  toInviteDetail,
  toReceivedInviteSummary,
} from '../../shared/types/collaborator.js'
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

// Thrown from inside the accept transaction to roll the invite back when the acceptor is already
// the owner or an editor of the list.
class AlreadyMemberError extends Error {
  override readonly name = 'AlreadyMemberError'
}

// Thrown from inside claimInviteSlot to roll the write back when the list already has another
// active invitation.
class InviteSlotTakenError extends Error {
  override readonly name = 'InviteSlotTakenError'
}

const INVITE_SLOT_TAKEN = 'slot-taken'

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

  // Inviting the same address again reissues its expired invitation (same row).
  const now = new Date()
  const expiredInvite = await findExpiredInviteForEmail(list.id, input.email, now)
  if (expiredInvite) return reissueInvite(list, owner, expiredInvite.id, HttpStatus.CREATED)

  const { rawToken, tokenHash, expiresAt } = issueInviteToken()
  const invite = await claimInviteSlot(list.id, now, (tx) =>
    insertListInvite(
      {
        listId: list.id,
        invitedByUserId: owner.id,
        invitedEmail: input.email,
        inviteTokenHash: tokenHash,
        inviteTokenExpiresAt: expiresAt,
      },
      tx,
    ),
  )
  if (invite === INVITE_SLOT_TAKEN) return serviceError(ErrorCode.COLLAB_ALREADY_MEMBER)
  if (!invite) return serviceError(ErrorCode.INTERNAL_ERROR)

  logInviteCreated(owner.id, list.id, invite.id)
  sendListInvitationEmail({ list, owner, invitedEmail: input.email, inviteToken: rawToken })

  return { data: buildInviteResponse(invite, rawToken), httpStatus: HttpStatus.CREATED }
}

// Only the token hash is stored, so a resend rotates the token: the previous link stops working.
export async function resendListInvite(
  list: ListRowWithOwner,
  owner: User,
  inviteId: string,
): Promise<ServiceResult<CreateInviteResponse>> {
  // An invitation is only reissued while the list has no editor.
  const existingEditor = await findActiveEditorForList(list.id)
  if (existingEditor) return serviceError(ErrorCode.COLLAB_ALREADY_MEMBER)
  return reissueInvite(list, owner, inviteId, HttpStatus.OK)
}

export async function previewListInvite(
  input: CollaboratorsPreviewInviteRequestParsed,
): Promise<ServiceResult<{ invite: ReceivedInviteSummary }>> {
  const invite = await findInviteByTokenHashWithListAndInviter(hashSha256Hex(input.token))
  if (!invite) return serviceError(ErrorCode.COLLAB_INVITE_NOT_FOUND)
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

// No expiry filter: an expired invite can still be revoked by the owner.
export async function revokeListInvite(
  ownerId: string,
  listId: string,
  inviteId: string,
): Promise<ServiceResult<null>> {
  const revoked = await transitionPendingInvite(
    inviteId,
    { inviteStatus: InviteStatuses.REVOKED },
    { listId },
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
  const rotation = await claimInviteSlot(list.id, now, (tx) =>
    rotateInviteToken(
      inviteId,
      list.id,
      { inviteTokenHash: tokenHash, inviteTokenExpiresAt: expiresAt },
      { now, lastSentBefore: new Date(now.getTime() - COLLAB_INVITE_RESEND_COOLDOWN_MS) },
      tx,
    ),
  )
  if (rotation === INVITE_SLOT_TAKEN) return serviceError(ErrorCode.COLLAB_ALREADY_MEMBER)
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

// One active (pending, unexpired) invitation per list; an expired one frees the slot (KEI-240).
// now() is not immutable, so no partial unique index can express it: the list row lock serialises
// the invitation writes of a list, and the check runs after the write, as its own statement, so it
// sees any invitation committed while this transaction waited for the lock.
async function claimInviteSlot(
  listId: string,
  now: Date,
  write: (tx: DbTransaction) => Promise<ListInvite | undefined>,
): Promise<ListInvite | undefined | typeof INVITE_SLOT_TAKEN> {
  try {
    return await db.transaction(async (tx) => {
      await lockList(listId, tx)
      const invite = await write(tx)
      if (invite && (await hasOtherActivePendingInvite(listId, invite.id, now, tx))) {
        throw new InviteSlotTakenError('List already has an active invitation')
      }
      return invite
    })
  } catch (error) {
    if (error instanceof InviteSlotTakenError) return INVITE_SLOT_TAKEN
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
  const status = resolveInviteStatus(invite, new Date())
  if (status === InviteStatuses.EXPIRED) return ErrorCode.COLLAB_INVITE_EXPIRED
  if (status !== InviteStatuses.PENDING) return ErrorCode.COLLAB_INVITE_ALREADY_RESOLVED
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
      const membership = await upsertListEditor(invite.listId, acceptor.id, tx)
      if (!membership) throw new AlreadyMemberError('Acceptor is already the owner or an editor')
      return updated
    })
  } catch (error) {
    if (error instanceof InviteResolvedError) {
      return serviceError(ErrorCode.COLLAB_INVITE_ALREADY_RESOLVED)
    }
    if (error instanceof AlreadyMemberError || isPgUniqueViolation(error)) {
      return serviceError(ErrorCode.COLLAB_ALREADY_MEMBER)
    }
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
