import { zValidator } from '@hono/zod-validator'
import { listsUpdateRequestSchema } from '@keimelion/sdk/schemas'
import { authMiddleware, getAuthUser } from '../../../shared/middlewares/auth.js'
import {
  getList,
  listContributorMiddleware,
} from '../../../shared/middlewares/list-access.middleware.js'
import { multipartOnly, RATE_LIMITS } from '../../../shared/utils/rate-limiter.js'
import { jsonResult } from '../../../shared/utils/response.js'
import { validationErrorHandler } from '../../../shared/utils/validation.js'
import { uuidParamSchema } from '../../../shared/schemas/params.js'
import {
  multipartBoolSchema,
  multipartJsonSchema,
  multipartNullableSchema,
  parseJsonOrMultipart,
  sendParseFailure,
} from '../../uploads/multipart.js'
import type { FeatureRouter } from '../../../shared/types/app.js'
import { updateUserList } from '../lists.service.js'

const multipartUpdateListSchema = listsUpdateRequestSchema.extend({
  occasionTypeId: multipartNullableSchema(listsUpdateRequestSchema.shape.occasionTypeId).optional(),
  eventDate: multipartNullableSchema(listsUpdateRequestSchema.shape.eventDate).optional(),
  tags: multipartJsonSchema(listsUpdateRequestSchema.shape.tags).optional(),
  clearCoverImage: multipartBoolSchema.optional(),
})

export function mountUpdateUserList(router: FeatureRouter): void {
  router.patch(
    '/:id',
    authMiddleware,
    RATE_LIMITS.STANDARD(),
    multipartOnly(RATE_LIMITS.UPLOAD()),
    zValidator('param', uuidParamSchema, validationErrorHandler),
    listContributorMiddleware({ paramName: 'id' }),
    async (context) => {
      const parsed = await parseJsonOrMultipart(context, {
        jsonSchema: listsUpdateRequestSchema,
        multipartSchema: multipartUpdateListSchema,
      })
      if (!parsed.ok) return sendParseFailure(parsed)

      const user = getAuthUser(context)
      const { clearCoverImage, ...fields } = parsed.data
      const input = {
        ...fields,
        coverBuffer: parsed.imageBuffer,
        clearCoverImage: clearCoverImage ?? false,
      }
      return jsonResult(context, await updateUserList(getList(context), user.id, input))
    },
  )
}
