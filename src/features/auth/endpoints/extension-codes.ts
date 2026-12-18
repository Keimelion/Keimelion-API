import { zValidator } from '@hono/zod-validator'
import { extensionCodeExchangeRequestSchema } from '@keimelion/sdk/schemas'
import { RATE_LIMITS } from '../../../shared/utils/rate-limiter.js'
import { authMiddleware, getAuthUser } from '../../../shared/middlewares/auth.js'
import { validationErrorHandler } from '../../../shared/utils/validation.js'
import { jsonResult } from '../../../shared/utils/response.js'
import { createExtensionCode, exchangeExtensionCode } from '../auth.service.js'
import type { FeatureRouter } from '../../../shared/types/app.js'

export function mountExtensionCodes(router: FeatureRouter): void {
  router.post('/extension-codes', RATE_LIMITS.SENSITIVE(), authMiddleware, async (context) =>
    jsonResult(context, await createExtensionCode(getAuthUser(context))),
  )

  router.post(
    '/extension-codes/exchange',
    RATE_LIMITS.SENSITIVE(),
    zValidator('json', extensionCodeExchangeRequestSchema, validationErrorHandler),
    async (context) => jsonResult(context, await exchangeExtensionCode(context.req.valid('json'))),
  )
}
