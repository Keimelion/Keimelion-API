import { authMiddleware } from './auth.js'
import { requireAdminOrModeratorMiddleware } from './require-admin-or-moderator.js'

export const adminOrModerator = [authMiddleware, requireAdminOrModeratorMiddleware] as const
