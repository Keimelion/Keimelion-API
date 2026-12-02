import { createFeatureRouter } from '../../shared/types/app.js'
import { waitlistRouter } from '../waitlist/waitlist.routes.js'
import { mountClickItemSource } from './endpoints/click-item-source.js'
import { mountGetPublicListBySlug } from './endpoints/get-list-by-slug.js'

export const publicRouter = createFeatureRouter()

mountGetPublicListBySlug(publicRouter)
mountClickItemSource(publicRouter)
publicRouter.route('/waitlist', waitlistRouter)
