import { createFeatureRouter } from '../../shared/types/app.js'
import { mountListItems } from './endpoints/list.js'
import { mountGetItem } from './endpoints/get.js'
import { mountPreviewItemFromUrl } from './endpoints/preview-from-url.js'
import { mountListCatalogTags } from './endpoints/list-tags.js'

export const itemsRouter = createFeatureRouter()

mountListItems(itemsRouter)
mountListCatalogTags(itemsRouter)
mountPreviewItemFromUrl(itemsRouter)
mountGetItem(itemsRouter)
