import { zValidator } from '@hono/zod-validator'
import { z } from 'zod'
import { EXTERNAL_PROVIDER_VALUES } from '@keimelion/sdk/enums'
import { externalLoginRequestSchema } from '@keimelion/sdk/schemas'
import { RATE_LIMITS } from '../../../shared/utils/rate-limiter.js'
import { validationErrorHandler } from '../../../shared/utils/validation.js'
import { jsonResult } from '../../../shared/utils/response.js'
import { matchAcceptLanguage } from '../../../shared/utils/locale.js'
import { loginWithProvider } from '../external/external-login.service.js'
import type { FeatureRouter } from '../../../shared/types/app.js'

const externalProviderParamSchema = z.object({ provider: z.enum(EXTERNAL_PROVIDER_VALUES) })

export function mountExternalLogin(router: FeatureRouter): void {
  router.post(
    '/oauth/:provider',
    RATE_LIMITS.STANDARD(),
    zValidator('param', externalProviderParamSchema, validationErrorHandler),
    zValidator('json', externalLoginRequestSchema, validationErrorHandler),
    async (context) => {
      const { provider } = context.req.valid('param')
      const input = context.req.valid('json')
      const browserLocale = matchAcceptLanguage(context.req.header('Accept-Language'))
      return jsonResult(context, await loginWithProvider(provider, input, browserLocale))
    },
  )
}
