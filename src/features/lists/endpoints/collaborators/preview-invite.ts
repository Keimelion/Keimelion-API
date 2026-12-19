import { zValidator } from '@hono/zod-validator'
import { collaboratorsPreviewInviteRequestSchema } from '@keimelion/sdk/schemas'
import { RATE_LIMITS } from '../../../../shared/utils/rate-limiter.js'
import { validationErrorHandler } from '../../../../shared/utils/validation.js'
import { jsonResult } from '../../../../shared/utils/response.js'
import type { FeatureRouter } from '../../../../shared/types/app.js'
import { previewListInvite } from '../../collaborators.service.js'

// Public on purpose: the invitee may not have an account yet. A POST keeps the token out of URLs
// and access logs.
export function mountPreviewInvite(router: FeatureRouter): void {
  router.post(
    '/invites/preview',
    RATE_LIMITS.SENSITIVE(),
    zValidator('json', collaboratorsPreviewInviteRequestSchema, validationErrorHandler),
    async (context) => jsonResult(context, await previewListInvite(context.req.valid('json'))),
  )
}
