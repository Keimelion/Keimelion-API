import { createFeatureRouter } from '../../shared/types/app.js'
import { mountClickItemSource } from './endpoints/click-item-source.js'
import { mountGetPublicListBySlug } from './endpoints/get-list-by-slug.js'
import { mountListInspirationLists } from './endpoints/list-inspiration-lists.js'

export const publicRouter = createFeatureRouter()

mountGetPublicListBySlug(publicRouter)
mountListInspirationLists(publicRouter)
mountClickItemSource(publicRouter)
