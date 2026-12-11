import { z } from 'zod'
import { createSlugSchema } from '@keimelion/sdk/schemas'

const LIST_SLUG_MIN_LENGTH = 1
const LIST_SLUG_MAX_LENGTH = 80

export const listSlugParamSchema = z.object({
  slug: createSlugSchema({
    min: LIST_SLUG_MIN_LENGTH,
    max: LIST_SLUG_MAX_LENGTH,
    example: 'my-wishlist-abc123',
  }),
})

export const uuidParamSchema = z.object({
  id: z.guid(),
})

export const itemSourceParamSchema = z.object({
  id: z.guid(),
  sourceId: z.guid(),
})

export const listInviteParamSchema = z.object({
  id: z.guid(),
  inviteId: z.guid(),
})

export const inviteIdParamSchema = z.object({
  inviteId: z.guid(),
})

export const listCollaboratorParamSchema = z.object({
  id: z.guid(),
  userId: z.guid(),
})
