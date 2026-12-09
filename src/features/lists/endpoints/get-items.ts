import { zValidator } from '@hono/zod-validator'
import { authMiddleware } from '../../../shared/middlewares/auth.js'
import {
  getList,
  listContributorMiddleware,
} from '../../../shared/middlewares/list-access.middleware.js'
import { getLocale } from '../../../shared/middlewares/resolve-locale.js'
import { jsonResult } from '../../../shared/utils/response.js'
import { validationErrorHandler } from '../../../shared/utils/validation.js'
import { uuidParamSchema } from '../../../shared/schemas/params.js'
import type { FeatureRouter } from '../../../shared/types/app.js'
import { getContributorListItems } from '../list-editor.service.js'

export function mountGetListItems(router: FeatureRouter): void {
  router.get(
    '/:id/items',
    authMiddleware,
    zValidator('param', uuidParamSchema, validationErrorHandler),
    listContributorMiddleware({ paramName: 'id' }),
    async (context) => {
      return jsonResult(
        context,
        await getContributorListItems(getList(context).id, getLocale(context)),
      )
    },
  )
}
