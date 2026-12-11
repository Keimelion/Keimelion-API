import { createFeatureRouter } from '../../../shared/types/app.js'
import { mountListViewedLists } from './endpoints/list-viewed-lists.js'
import { mountRecordViewedList } from './endpoints/record-viewed-list.js'
import { mountRemoveViewedList } from './endpoints/remove-viewed-list.js'

export const viewedListsRouter = createFeatureRouter()

mountListViewedLists(viewedListsRouter)
mountRecordViewedList(viewedListsRouter)
mountRemoveViewedList(viewedListsRouter)
