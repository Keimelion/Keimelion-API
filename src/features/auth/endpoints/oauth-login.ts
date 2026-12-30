import { zValidator } from '@hono/zod-validator'
import { z } from 'zod'
import { OAUTH_PROVIDER_VALUES } from '@keimelion/sdk/enums'
import { oauthLoginRequestSchema } from '@keimelion/sdk/schemas'
import { RATE_LIMITS } from '../../../shared/utils/rate-limiter.js'
import { validationErrorHandler } from '../../../shared/utils/validation.js'
import { jsonResult } from '../../../shared/utils/response.js'
import { matchAcceptLanguage } from '../../../shared/utils/locale.js'
import { loginWithOauth } from '../oauth/oauth-login.service.js'
import type { FeatureRouter } from '../../../shared/types/app.js'

const oauthProviderParamSchema = z.object({ provider: z.enum(OAUTH_PROVIDER_VALUES) })

export function mountOauthLogin(router: FeatureRouter): void {
  router.post(
    '/oauth/:provider',
    RATE_LIMITS.STANDARD(),
    zValidator('param', oauthProviderParamSchema, validationErrorHandler),
    zValidator('json', oauthLoginRequestSchema, validationErrorHandler),
    async (context) => {
      const { provider } = context.req.valid('param')
      const input = context.req.valid('json')
      const browserLocale = matchAcceptLanguage(context.req.header('Accept-Language'))
      return jsonResult(context, await loginWithOauth(provider, input, browserLocale))
    },
  )
}
