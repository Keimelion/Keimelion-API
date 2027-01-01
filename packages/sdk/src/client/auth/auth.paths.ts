export const AuthPaths = {
  REGISTER: '/v1/auth/register',
  VERIFY_EMAIL: '/v1/auth/verify-email',
  RESEND_VERIFICATION: '/v1/auth/resend-verification',
  LOGIN: '/v1/auth/login',
  LOGIN_WITH_PROVIDER: '/v1/auth/oauth/:provider',
  SIGN_UP_WITH_PROVIDER: '/v1/auth/oauth/:provider/sign-up',
  REFRESH: '/v1/auth/refresh',
  LOGOUT: '/v1/auth/logout',
  CREATE_EXTENSION_CODE: '/v1/auth/extension-codes',
  EXCHANGE_EXTENSION_CODE: '/v1/auth/extension-codes/exchange',
  FORGOT_PASSWORD: '/v1/auth/forgot-password',
  RESET_PASSWORD: '/v1/auth/reset-password',
} as const
