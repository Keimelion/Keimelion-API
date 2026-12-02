import { zValidator } from '@hono/zod-validator'
import { ErrorCode } from '@keimelion/sdk/enums'
import { uuidParamSchema } from '../../../shared/schemas/params.js'
import { RATE_LIMITS } from '../../../shared/utils/rate-limiter.js'
import { sendError } from '../../../shared/utils/response.js'
import { validationErrorHandler } from '../../../shared/utils/validation.js'
import { clickItemSource } from '../public-item-sources.service.js'
import type { FeatureRouter } from '../../../shared/types/app.js'

export function mountClickItemSource(router: FeatureRouter): void {
  router.get(
    '/item-sources/:id/click',
    RATE_LIMITS.PUBLIC(),
    zValidator('param', uuidParamSchema, validationErrorHandler),
    async (context) => {
      const { id } = context.req.valid('param')
      const destinationUrl = await clickItemSource(id)
      if (destinationUrl === null) return sendError(ErrorCode.NOT_FOUND)
      return context.redirect(destinationUrl)
    },
  )
}
