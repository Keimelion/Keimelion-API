// Services that sign a user in from their own page (POST /v1/auth/oauth/:provider)
export const EXTERNAL_PROVIDER_VALUES = ['google'] as const
export type ExternalProvider = (typeof EXTERNAL_PROVIDER_VALUES)[number]

export const AUTH_PROVIDER_VALUES = ['email', ...EXTERNAL_PROVIDER_VALUES] as const
export type AuthProvider = (typeof AUTH_PROVIDER_VALUES)[number]
