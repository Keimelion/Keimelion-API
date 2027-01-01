import type { ExternalProvider } from '../../enums/auth-provider.js'
import { HttpMethod } from '../../enums/http.js'
import { loginResponseSchema } from '../../schemas/auth/login.js'
import type { LoginRequestInput, LoginResponseParsed } from '../../schemas/auth/login.js'
import { externalLoginResponseSchema } from '../../schemas/auth/external-login.js'
import type {
  ExternalLoginRequestInput,
  ExternalLoginResponseParsed,
  ExternalSignUpRequestInput,
} from '../../schemas/auth/external-login.js'
import { refreshResponseSchema } from '../../schemas/auth/refresh.js'
import type { RefreshRequestInput, RefreshResponseParsed } from '../../schemas/auth/refresh.js'
import { logoutResponseSchema } from '../../schemas/auth/logout.js'
import type { LogoutRequestInput, LogoutResponseParsed } from '../../schemas/auth/logout.js'
import { registerResponseSchema } from '../../schemas/auth/register.js'
import type { RegisterRequestInput, RegisterResponseParsed } from '../../schemas/auth/register.js'
import { verifyEmailResponseSchema } from '../../schemas/auth/verify-email.js'
import type {
  VerifyEmailRequestInput,
  VerifyEmailResponseParsed,
} from '../../schemas/auth/verify-email.js'
import { resendVerificationResponseSchema } from '../../schemas/auth/resend-verification.js'
import type {
  ResendVerificationRequestInput,
  ResendVerificationResponseParsed,
} from '../../schemas/auth/resend-verification.js'
import { forgotPasswordResponseSchema } from '../../schemas/auth/forgot-password.js'
import type {
  ForgotPasswordRequestInput,
  ForgotPasswordResponseParsed,
} from '../../schemas/auth/forgot-password.js'
import { resetPasswordResponseSchema } from '../../schemas/auth/reset-password.js'
import type {
  ResetPasswordRequestInput,
  ResetPasswordResponseParsed,
} from '../../schemas/auth/reset-password.js'
import {
  extensionCodeCreateResponseSchema,
  extensionCodeExchangeResponseSchema,
} from '../../schemas/auth/extension-code.js'
import type {
  ExtensionCodeCreateResponseParsed,
  ExtensionCodeExchangeRequestInput,
  ExtensionCodeExchangeResponseParsed,
} from '../../schemas/auth/extension-code.js'
import { RequestAuthMode } from '../_core/http-client.js'
import type { HttpClient } from '../_core/http-client.js'
import { AuthPaths } from './auth.paths.js'

export interface AuthClient {
  register(input: RegisterRequestInput | FormData): Promise<RegisterResponseParsed>
  verifyEmail(input: VerifyEmailRequestInput): Promise<VerifyEmailResponseParsed>
  resendVerification(
    input: ResendVerificationRequestInput,
  ): Promise<ResendVerificationResponseParsed>
  login(input: LoginRequestInput): Promise<LoginResponseParsed>
  loginWithProvider(
    provider: ExternalProvider,
    input: ExternalLoginRequestInput,
  ): Promise<ExternalLoginResponseParsed>
  signUpWithProvider(
    provider: ExternalProvider,
    input: ExternalSignUpRequestInput,
  ): Promise<ExternalLoginResponseParsed>
  refresh(input: RefreshRequestInput): Promise<RefreshResponseParsed>
  logout(input?: LogoutRequestInput): Promise<LogoutResponseParsed>
  createExtensionCode(): Promise<ExtensionCodeCreateResponseParsed>
  exchangeExtensionCode(
    input: ExtensionCodeExchangeRequestInput,
  ): Promise<ExtensionCodeExchangeResponseParsed>
  forgotPassword(input: ForgotPasswordRequestInput): Promise<ForgotPasswordResponseParsed>
  resetPassword(input: ResetPasswordRequestInput): Promise<ResetPasswordResponseParsed>
}

export function createAuthClient(http: HttpClient): AuthClient {
  return {
    register: (input) =>
      http.request({
        method: HttpMethod.POST,
        path: AuthPaths.REGISTER,
        body: input,
        auth: RequestAuthMode.NONE,
        responseSchema: registerResponseSchema,
      }),
    verifyEmail: (input) =>
      http.request({
        method: HttpMethod.POST,
        path: AuthPaths.VERIFY_EMAIL,
        body: input,
        auth: RequestAuthMode.NONE,
        responseSchema: verifyEmailResponseSchema,
      }),
    resendVerification: (input) =>
      http.request({
        method: HttpMethod.POST,
        path: AuthPaths.RESEND_VERIFICATION,
        body: input,
        auth: RequestAuthMode.NONE,
        responseSchema: resendVerificationResponseSchema,
      }),
    login: (input) =>
      http.request({
        method: HttpMethod.POST,
        path: AuthPaths.LOGIN,
        body: input,
        auth: RequestAuthMode.NONE,
        responseSchema: loginResponseSchema,
      }),
    loginWithProvider: (provider, input) =>
      http.request({
        method: HttpMethod.POST,
        path: AuthPaths.LOGIN_WITH_PROVIDER,
        pathParams: { provider },
        body: input,
        auth: RequestAuthMode.NONE,
        responseSchema: externalLoginResponseSchema,
      }),
    signUpWithProvider: (provider, input) =>
      http.request({
        method: HttpMethod.POST,
        path: AuthPaths.SIGN_UP_WITH_PROVIDER,
        pathParams: { provider },
        body: input,
        auth: RequestAuthMode.NONE,
        responseSchema: externalLoginResponseSchema,
      }),
    refresh: (input) =>
      http.request({
        method: HttpMethod.POST,
        path: AuthPaths.REFRESH,
        body: input,
        auth: RequestAuthMode.NONE,
        responseSchema: refreshResponseSchema,
      }),
    logout: (input = {}) =>
      http.request({
        method: HttpMethod.POST,
        path: AuthPaths.LOGOUT,
        body: input,
        responseSchema: logoutResponseSchema,
      }),
    createExtensionCode: () =>
      http.request({
        method: HttpMethod.POST,
        path: AuthPaths.CREATE_EXTENSION_CODE,
        responseSchema: extensionCodeCreateResponseSchema,
      }),
    exchangeExtensionCode: (input) =>
      http.request({
        method: HttpMethod.POST,
        path: AuthPaths.EXCHANGE_EXTENSION_CODE,
        body: input,
        auth: RequestAuthMode.NONE,
        responseSchema: extensionCodeExchangeResponseSchema,
      }),
    forgotPassword: (input) =>
      http.request({
        method: HttpMethod.POST,
        path: AuthPaths.FORGOT_PASSWORD,
        body: input,
        auth: RequestAuthMode.NONE,
        responseSchema: forgotPasswordResponseSchema,
      }),
    resetPassword: (input) =>
      http.request({
        method: HttpMethod.POST,
        path: AuthPaths.RESET_PASSWORD,
        body: input,
        auth: RequestAuthMode.NONE,
        responseSchema: resetPasswordResponseSchema,
      }),
  }
}
