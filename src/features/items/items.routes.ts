import { createFeatureRouter } from '../../shared/types/app.js'
import { mountListItems } from './endpoints/list.js'
import { mountGetItem } from './endpoints/get.js'
import { mountPreviewItemFromUrl } from './endpoints/preview-from-url.js'

export const itemsRouter = createFeatureRouter()

mountListItems(itemsRouter)
mountPreviewItemFromUrl(itemsRouter)
mountGetItem(itemsRouter)
