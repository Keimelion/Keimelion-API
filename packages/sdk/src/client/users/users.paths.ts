export const UsersPaths = {
  ME: '/v1/users/me',
  UPDATE_ME: '/v1/users/me',
  DELETE_ME: '/v1/users/me',
  CHANGE_PASSWORD: '/v1/users/me/change-password',
  REQUEST_EMAIL_CHANGE: '/v1/users/me/request-email-change',
  CONFIRM_EMAIL_CHANGE: '/v1/users/me/confirm-email-change',
  RESERVATIONS: '/v1/users/me/reservations',
  VIEWED_LISTS: '/v1/users/me/viewed-lists',
  VIEWED_LIST: '/v1/users/me/viewed-lists/:slug',
  EXPORT: '/v1/users/me/export',
} as const
