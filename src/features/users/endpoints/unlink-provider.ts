import { zValidator } from '@hono/zod-validator'
import { usersUnlinkProviderRequestSchema } from '@keimelion/sdk/schemas'
import { resolveEmailLocale } from '../../../shared/mail/mail.locale.js'
import { externalProviderParamSchema } from '../../../shared/schemas/external-provider-param.js'
import { RATE_LIMITS } from '../../../shared/utils/rate-limiter.js'
import { validationErrorHandler } from '../../../shared/utils/validation.js'
import { authMiddleware, getAuthUser } from '../../../shared/middlewares/auth.js'
import { jsonResult } from '../../../shared/utils/response.js'
import { unlinkProvider } from '../users.sign-in-methods.service.js'
import type { FeatureRouter } from '../../../shared/types/app.js'

export function mountUnlinkProvider(router: FeatureRouter): void {
  router.post(
    '/me/linked-providers/:provider/unlink',
    authMiddleware,
    RATE_LIMITS.STRICT(),
    zValidator('param', externalProviderParamSchema, validationErrorHandler),
    zValidator('json', usersUnlinkProviderRequestSchema, validationErrorHandler),
    async (context) => {
      const { provider } = context.req.valid('param')
      const request = context.req.valid('json')
      const emailLocale = resolveEmailLocale(context.req.header('Accept-Language'))
      const result = await unlinkProvider(getAuthUser(context).id, {
        provider,
        request,
        emailLocale,
      })
      return jsonResult(context, result)
    },
  )
}
