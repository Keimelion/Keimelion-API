import { zValidator } from '@hono/zod-validator'
import { usersListViewedListsQuerySchema } from '@keimelion/sdk/schemas'
import { authMiddleware, getAuthUser } from '../../../../shared/middlewares/auth.js'
import { getLocale } from '../../../../shared/middlewares/resolve-locale.js'
import { jsonResult } from '../../../../shared/utils/response.js'
import { validationErrorHandler } from '../../../../shared/utils/validation.js'
import { listViewedLists } from '../viewed-lists.service.js'
import type { FeatureRouter } from '../../../../shared/types/app.js'

export function mountListViewedLists(router: FeatureRouter): void {
  router.get(
    '/',
    authMiddleware,
    zValidator('query', usersListViewedListsQuerySchema, validationErrorHandler),
    async (context) => {
      const user = getAuthUser(context)
      const query = context.req.valid('query')
      return jsonResult(context, await listViewedLists(user.id, query, getLocale(context)))
    },
  )
}
