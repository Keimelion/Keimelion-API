import { zValidator } from '@hono/zod-validator'
import { externalSignUpRequestSchema } from '@keimelion/sdk/schemas'
import { externalProviderParamSchema } from '../../../shared/schemas/external-provider-param.js'
import { RATE_LIMITS } from '../../../shared/utils/rate-limiter.js'
import { validationErrorHandler } from '../../../shared/utils/validation.js'
import { jsonResult } from '../../../shared/utils/response.js'
import { matchAcceptLanguage } from '../../../shared/utils/locale.js'
import { signUpWithProvider } from '../external/external-login.service.js'
import type { FeatureRouter } from '../../../shared/types/app.js'

export function mountExternalSignUp(router: FeatureRouter): void {
  router.post(
    '/oauth/:provider/sign-up',
    RATE_LIMITS.STANDARD(),
    zValidator('param', externalProviderParamSchema, validationErrorHandler),
    zValidator('json', externalSignUpRequestSchema, validationErrorHandler),
    async (context) => {
      const { provider } = context.req.valid('param')
      const input = context.req.valid('json')
      const browserLocale = matchAcceptLanguage(context.req.header('Accept-Language'))
      return jsonResult(context, await signUpWithProvider(provider, input, browserLocale))
    },
  )
}
