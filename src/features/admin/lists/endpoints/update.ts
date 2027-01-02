import { zValidator } from '@hono/zod-validator'
import { adminListsUpdateRequestSchema } from '@keimelion/sdk/schemas'
import { adminOnly } from '../../../../shared/middlewares/admin-only.js'
import { jsonResult } from '../../../../shared/utils/response.js'
import { validationErrorHandler } from '../../../../shared/utils/validation.js'
import { getAuthUser } from '../../../../shared/middlewares/auth.js'
import { multipartOnly, RATE_LIMITS } from '../../../../shared/utils/rate-limiter.js'
import { uuidParamSchema } from '../../../../shared/schemas/params.js'
import {
  multipartBoolSchema,
  multipartJsonSchema,
  multipartNullableSchema,
  parseJsonOrMultipart,
  sendParseFailure,
} from '../../../uploads/multipart.js'
import type { FeatureRouter } from '../../../../shared/types/app.js'
import { updateListById } from '../admin-lists.service.js'

const multipartAdminUpdateListSchema = adminListsUpdateRequestSchema.extend({
  occasionTypeId: multipartNullableSchema(
    adminListsUpdateRequestSchema.shape.occasionTypeId,
  ).optional(),
  eventDate: multipartNullableSchema(adminListsUpdateRequestSchema.shape.eventDate).optional(),
  tags: multipartJsonSchema(adminListsUpdateRequestSchema.shape.tags).optional(),
  clearCoverImage: multipartBoolSchema.optional(),
  isInspiration: multipartBoolSchema.optional(),
})

export function mountUpdateList(router: FeatureRouter): void {
  router.patch(
    '/:id',
    ...adminOnly,
    RATE_LIMITS.STANDARD(),
    multipartOnly(RATE_LIMITS.UPLOAD()),
    zValidator('param', uuidParamSchema, validationErrorHandler),
    async (context) => {
      const parsed = await parseJsonOrMultipart(context, {
        jsonSchema: adminListsUpdateRequestSchema,
        multipartSchema: multipartAdminUpdateListSchema,
      })
      if (!parsed.ok) return sendParseFailure(parsed)

      const admin = getAuthUser(context)
      const { id } = context.req.valid('param')
      const { clearCoverImage, ...fields } = parsed.data
      const input = {
        ...fields,
        coverBuffer: parsed.imageBuffer,
        clearCoverImage: clearCoverImage ?? false,
      }
      return jsonResult(context, await updateListById(admin.id, id, input))
    },
  )
}
