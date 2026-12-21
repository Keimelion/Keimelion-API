import { createFeatureRouter } from '../../shared/types/app.js'
import { mountClickItemSource } from './endpoints/click-item-source.js'
import { mountGetFeaturedInspirationList } from './endpoints/get-featured-inspiration-list.js'
import { mountGetPublicListBySlug } from './endpoints/get-list-by-slug.js'
import { mountListInspirationLists } from './endpoints/list-inspiration-lists.js'
import { mountListInspirationOccasions } from './endpoints/list-inspiration-occasions.js'

export const publicRouter = createFeatureRouter()

mountGetPublicListBySlug(publicRouter)
mountListInspirationLists(publicRouter)
mountListInspirationOccasions(publicRouter)
mountGetFeaturedInspirationList(publicRouter)
mountClickItemSource(publicRouter)
