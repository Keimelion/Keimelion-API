import { createFeatureRouter } from '../../shared/types/app.js'
import { adminUsersRouter } from './users/admin-users.routes.js'
import { adminBanRouter } from './ban/admin-ban.routes.js'
import { adminOccasionTypesRouter } from './occasion-types/admin-occasion-types.routes.js'
import { adminShopsRouter } from './shops/admin-shops.routes.js'
import { adminItemsRouter } from './items/admin-items.routes.js'
import { adminListsRouter } from './lists/admin-lists.routes.js'
import { adminCategoriesRouter } from './categories/admin-categories.routes.js'
import { adminTagsRouter } from './tags/admin-tags.routes.js'
import { adminFeedbackRouter } from './feedback/admin-feedback.routes.js'
import { adminReservationsRouter } from './reservations/admin-reservations.routes.js'
import { adminListInvitesRouter } from './list-invites/admin-list-invites.routes.js'
import { adminReportsRouter } from './reports/admin-reports.routes.js'
import { adminStatsRouter } from './stats/admin-stats.routes.js'

export const adminRouter = createFeatureRouter()

adminRouter.route('/users', adminUsersRouter)
adminRouter.route('/users', adminBanRouter)
adminRouter.route('/occasion-types', adminOccasionTypesRouter)
adminRouter.route('/shops', adminShopsRouter)
adminRouter.route('/items', adminItemsRouter)
adminRouter.route('/lists', adminListsRouter)
adminRouter.route('/categories', adminCategoriesRouter)
adminRouter.route('/tags', adminTagsRouter)
adminRouter.route('/feedback', adminFeedbackRouter)
adminRouter.route('/reservations', adminReservationsRouter)
adminRouter.route('/collaborator-invites', adminListInvitesRouter)
adminRouter.route('/reports', adminReportsRouter)
adminRouter.route('/stats', adminStatsRouter)
