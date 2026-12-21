export const CollaboratorsPaths = {
  CREATE_INVITE: '/v1/lists/:id/collaborators/invites',
  REVOKE_INVITE: '/v1/lists/:id/collaborators/invites/:inviteId',
  RESEND_INVITE: '/v1/lists/:id/collaborators/invites/:inviteId/resend',
  REMOVE_COLLABORATOR: '/v1/lists/:id/collaborators/:userId',
  LEAVE_LIST: '/v1/lists/:id/collaborators/me',
  PREVIEW_INVITE: '/v1/collaborators/invites/preview',
  ACCEPT_INVITE: '/v1/collaborators/invites/accept',
  DECLINE_INVITE: '/v1/collaborators/invites/decline',
  LIST_MY_INVITES: '/v1/collaborators/invites',
  ACCEPT_INVITE_BY_ID: '/v1/collaborators/invites/:inviteId/accept',
  DECLINE_INVITE_BY_ID: '/v1/collaborators/invites/:inviteId/decline',
} as const
