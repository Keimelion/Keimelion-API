import { zValidator } from '@hono/zod-validator'
import { usersLinkProviderRequestSchema } from '@keimelion/sdk/schemas'
import { resolveEmailLocale } from '../../../shared/mail/mail.locale.js'
import { externalProviderParamSchema } from '../../../shared/schemas/external-provider-param.js'
import { RATE_LIMITS } from '../../../shared/utils/rate-limiter.js'
import { validationErrorHandler } from '../../../shared/utils/validation.js'
import { authMiddleware, getAuthUser } from '../../../shared/middlewares/auth.js'
import { jsonResult } from '../../../shared/utils/response.js'
import { linkProvider } from '../users.sign-in-methods.service.js'
import type { FeatureRouter } from '../../../shared/types/app.js'

export function mountLinkProvider(router: FeatureRouter): void {
  router.post(
    '/me/linked-providers/:provider',
    authMiddleware,
    RATE_LIMITS.STRICT(),
    zValidator('param', externalProviderParamSchema, validationErrorHandler),
    zValidator('json', usersLinkProviderRequestSchema, validationErrorHandler),
    async (context) => {
      const { provider } = context.req.valid('param')
      const grant = context.req.valid('json')
      const emailLocale = resolveEmailLocale(context.req.header('Accept-Language'))
      const result = await linkProvider(getAuthUser(context), { provider, grant, emailLocale })
      return jsonResult(context, result)
    },
  )
}
