import { zValidator } from '@hono/zod-validator'
import { adminStatsGetQuerySchema } from '@keimelion/sdk/schemas'
import { adminOnly } from '../../../../shared/middlewares/admin-only.js'
import { jsonResult } from '../../../../shared/utils/response.js'
import { validationErrorHandler } from '../../../../shared/utils/validation.js'
import type { FeatureRouter } from '../../../../shared/types/app.js'
import { getDailyStats } from '../admin-stats.service.js'

export function mountGetStats(router: FeatureRouter): void {
  router.get(
    '/',
    ...adminOnly,
    zValidator('query', adminStatsGetQuerySchema, validationErrorHandler),
    async (context) => {
      const { days } = context.req.valid('query')
      return jsonResult(context, await getDailyStats(days))
    },
  )
}
