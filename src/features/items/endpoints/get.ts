import { zValidator } from '@hono/zod-validator'
import { jsonResult } from '../../../shared/utils/response.js'
import { validationErrorHandler } from '../../../shared/utils/validation.js'
import { uuidParamSchema } from '../../../shared/schemas/params.js'
import { getLocale } from '../../../shared/middlewares/resolve-locale.js'
import type { FeatureRouter } from '../../../shared/types/app.js'
import { getItemById } from '../items.service.js'
import {
  getOptionalAuthUser,
  optionalAuthMiddleware,
} from '../../../shared/middlewares/optional-auth.js'

export function mountGetItem(router: FeatureRouter): void {
  router.get(
    '/:id',
    zValidator('param', uuidParamSchema, validationErrorHandler),
    optionalAuthMiddleware,
    async (context) => {
      const { id } = context.req.valid('param')
      const locale = getLocale(context)
      const user = getOptionalAuthUser(context)
      return jsonResult(context, await getItemById(id, locale, user?.id ?? null))
    },
  )
}
