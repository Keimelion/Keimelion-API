import type { ListInvite } from '../../db/entities/list-invites/list-invites.schema.js'
import type { List } from '../../db/entities/lists/lists.schema.js'
import { InviteStatuses } from '@keimelion/sdk/enums'
import type { InviteStatus } from '@keimelion/sdk/enums'
import type { ListUserWithUser } from './list.js'
import type { UserRowWithAvatar } from './user.js'
import { toImageDetail } from '../../features/uploads/images.mapper.js'
import type {
  PublicUserSummaryParsed,
  CollaboratorDetailParsed,
  CollaboratorSummaryParsed,
  ListMemberSummaryParsed,
  ReceivedInviteSummaryParsed,
} from '@keimelion/sdk/schemas'

// Identity of a list member as seen by the other members — deliberately narrower than
// UserDetail so an editor never receives the owner's account settings (role, CGV, opt-ins…).
export type ListMemberUser = ListMemberSummaryParsed

export type CollaboratorSummary = CollaboratorSummaryParsed

export type CollaboratorDetail = CollaboratorDetailParsed

export type ReceivedInviteSummary = ReceivedInviteSummaryParsed

export interface ReceivedInviteRow extends ListInvite {
  list: List
  invitedByUser: UserRowWithAvatar | null
}

export function isInviteTokenExpired(
  invite: Pick<ListInvite, 'inviteTokenExpiresAt'>,
  now: Date,
): boolean {
  return invite.inviteTokenExpiresAt.getTime() <= now.getTime()
}

// `expired` is never stored: a pending invitation past its expiry reads as expired. It keeps its
// row until resent, revoked or the list is deleted (KEI-240), and no longer holds the list's slot.
export function resolveInviteStatus(
  invite: Pick<ListInvite, 'inviteStatus' | 'inviteTokenExpiresAt'>,
  now: Date,
): InviteStatus {
  if (invite.inviteStatus === InviteStatuses.PENDING && isInviteTokenExpired(invite, now)) {
    return InviteStatuses.EXPIRED
  }
  return invite.inviteStatus
}

export function toListMemberUser(user: UserRowWithAvatar): ListMemberUser {
  const { avatarImage } = user
  return {
    id: user.id,
    email: user.email,
    username: user.username ?? null,
    avatar: avatarImage ? toImageDetail(avatarImage) : null,
  }
}

export function toMemberSummary(row: ListUserWithUser): CollaboratorSummary {
  return {
    inviteId: null,
    user: row.user ? toListMemberUser(row.user) : null,
    invitedEmail: null,
    status: InviteStatuses.ACCEPTED,
    role: row.role,
    expiresAt: null,
  }
}

export function toInviteSummary(row: ListInvite, now: Date): CollaboratorSummary {
  return {
    inviteId: row.id,
    user: null,
    invitedEmail: row.invitedEmail,
    status: resolveInviteStatus(row, now),
    role: row.role,
    expiresAt: row.inviteTokenExpiresAt,
  }
}

export function toInviteDetail(
  row: ListInvite,
  user: UserRowWithAvatar | null = null,
): CollaboratorDetail {
  return {
    id: row.id,
    listId: row.listId,
    user: user ? toListMemberUser(user) : null,
    invitedEmail: row.invitedEmail,
    inviteStatus: row.inviteStatus,
    role: row.role,
    acceptedAt: row.acceptedAt ?? null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  }
}

// A soft-deleted inviter is shown as absent, like a hard-deleted one (FK set null).
export function toReceivedInviteSummary(row: ReceivedInviteRow): ReceivedInviteSummary {
  const { invitedByUser } = row
  return {
    id: row.id,
    list: {
      id: row.list.id,
      title: row.list.title,
      occasionTypeId: row.list.occasionTypeId ?? null,
    },
    inviter: invitedByUser && !invitedByUser.deletedAt ? toInviter(invitedByUser) : null,
    invitedEmail: row.invitedEmail,
    role: row.role,
    createdAt: row.createdAt,
    expiresAt: row.inviteTokenExpiresAt,
  }
}

function toInviter(user: UserRowWithAvatar): PublicUserSummaryParsed {
  return {
    id: user.id,
    username: user.username ?? null,
    avatar: user.avatarImage ? toImageDetail(user.avatarImage) : null,
  }
}
