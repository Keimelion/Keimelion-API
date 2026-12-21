export const InviteStatuses = {
  PENDING: 'pending',
  ACCEPTED: 'accepted',
  DECLINED: 'declined',
  REVOKED: 'revoked',
  // An invitation past its expiry: kept (and shown to the owner) until resent, revoked or the list is deleted.
  EXPIRED: 'expired',
} as const

export type InviteStatus = (typeof InviteStatuses)[keyof typeof InviteStatuses]

export const INVITE_STATUS_VALUES = Object.values(InviteStatuses) as [
  InviteStatus,
  ...InviteStatus[],
]
