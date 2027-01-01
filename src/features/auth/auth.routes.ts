import { createFeatureRouter } from '../../shared/types/app.js'
import { mountRegister } from './endpoints/register.js'
import { mountVerifyEmail } from './endpoints/verify-email.js'
import { mountResendVerification } from './endpoints/resend-verification.js'
import { mountLogin } from './endpoints/login.js'
import { mountExternalLogin } from './endpoints/external-login.js'
import { mountExternalSignUp } from './endpoints/external-sign-up.js'
import { mountLogout } from './endpoints/logout.js'
import { mountForgotPassword } from './endpoints/forgot-password.js'
import { mountResetPassword } from './endpoints/reset-password.js'
import { mountRefresh } from './endpoints/refresh.js'
import { mountExtensionCodes } from './endpoints/extension-codes.js'

export const authRouter = createFeatureRouter()
mountRegister(authRouter)
mountVerifyEmail(authRouter)
mountResendVerification(authRouter)
mountLogin(authRouter)
mountExternalLogin(authRouter)
mountExternalSignUp(authRouter)
mountLogout(authRouter)
mountForgotPassword(authRouter)
mountResetPassword(authRouter)
mountRefresh(authRouter)
mountExtensionCodes(authRouter)
