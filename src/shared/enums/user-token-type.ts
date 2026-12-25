export const UserTokenTypes = {
  EMAIL_VERIFICATION: 'email_verification',
  PASSWORD_RESET: 'password_reset',
} as const

export type UserTokenType = (typeof UserTokenTypes)[keyof typeof UserTokenTypes]

export const USER_TOKEN_TYPE_VALUES = Object.values(UserTokenTypes) as [
  UserTokenType,
  ...UserTokenType[],
]
