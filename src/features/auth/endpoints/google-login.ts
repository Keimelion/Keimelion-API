import { zValidator } from '@hono/zod-validator'
import { googleLoginRequestSchema } from '@keimelion/sdk/schemas'
import { RATE_LIMITS } from '../../../shared/utils/rate-limiter.js'
import { validationErrorHandler } from '../../../shared/utils/validation.js'
import { jsonResult } from '../../../shared/utils/response.js'
import { matchAcceptLanguage } from '../../../shared/utils/locale.js'
import { loginWithGoogle } from '../google/google-login.service.js'
import type { FeatureRouter } from '../../../shared/types/app.js'

export function mountGoogleLogin(router: FeatureRouter): void {
  router.post(
    '/oauth/google',
    RATE_LIMITS.STANDARD(),
    zValidator('json', googleLoginRequestSchema, validationErrorHandler),
    async (context) => {
      const input = context.req.valid('json')
      const browserLocale = matchAcceptLanguage(context.req.header('Accept-Language'))
      return jsonResult(context, await loginWithGoogle(input, browserLocale))
    },
  )
}
