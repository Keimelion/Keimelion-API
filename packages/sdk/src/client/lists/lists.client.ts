import { HttpMethod } from '../../enums/http.js'
import { noContentResponseSchema } from '../../schemas/_shared/no-content.js'
import type { NoContentResponseParsed } from '../../schemas/_shared/no-content.js'
import { listsAddItemResponseSchema } from '../../schemas/lists/add-item.js'
import type {
  ListsAddItemRequestInput,
  ListsAddItemResponseParsed,
} from '../../schemas/lists/add-item.js'
import { listsCreateResponseSchema } from '../../schemas/lists/create-list.js'
import { listsDuplicateResponseSchema } from '../../schemas/lists/duplicate-list.js'
import type {
  ListsDuplicateRequestInput,
  ListsDuplicateResponseParsed,
} from '../../schemas/lists/duplicate-list.js'
import type {
  ListsCreateRequestInput,
  ListsCreateResponseParsed,
} from '../../schemas/lists/create-list.js'
import { listsGetItemsResponseSchema } from '../../schemas/lists/get-items.js'
import type { ListsGetItemsResponseParsed } from '../../schemas/lists/get-items.js'
import { listsGetResponseSchema } from '../../schemas/lists/get-list.js'
import type { ListsGetResponseParsed } from '../../schemas/lists/get-list.js'
import { listsListResponseSchema } from '../../schemas/lists/list-lists.js'
import type {
  ListsListQueryInput,
  ListsListResponseParsed,
} from '../../schemas/lists/list-lists.js'
import type { ListsReorderItemsRequestInput } from '../../schemas/lists/reorder-items.js'
import { listsSetVisibilityResponseSchema } from '../../schemas/lists/set-visibility.js'
import type {
  ListsSetVisibilityRequestInput,
  ListsSetVisibilityResponseParsed,
} from '../../schemas/lists/set-visibility.js'
import { listsUpdateResponseSchema } from '../../schemas/lists/update-list.js'
import type {
  ListsUpdateRequestInput,
  ListsUpdateResponseParsed,
} from '../../schemas/lists/update-list.js'
import type { HttpClient } from '../_core/http-client.js'
import { ListsPaths } from './lists.paths.js'

export interface ListsClient {
  list(query?: ListsListQueryInput): Promise<ListsListResponseParsed>
  create(input: ListsCreateRequestInput): Promise<ListsCreateResponseParsed>
  get(id: string): Promise<ListsGetResponseParsed>
  update(id: string, input: ListsUpdateRequestInput | FormData): Promise<ListsUpdateResponseParsed>
  delete(id: string): Promise<NoContentResponseParsed>
  addItem(
    id: string,
    input: ListsAddItemRequestInput | FormData,
  ): Promise<ListsAddItemResponseParsed>
  getItems(id: string): Promise<ListsGetItemsResponseParsed>
  reorderItems(id: string, input: ListsReorderItemsRequestInput): Promise<NoContentResponseParsed>
  setVisibility(
    id: string,
    input: ListsSetVisibilityRequestInput,
  ): Promise<ListsSetVisibilityResponseParsed>
  duplicate(id: string, input?: ListsDuplicateRequestInput): Promise<ListsDuplicateResponseParsed>
}

export function createListsClient(http: HttpClient): ListsClient {
  return {
    list: (query = {}) =>
      http.request({
        method: HttpMethod.GET,
        path: ListsPaths.LIST,
        query,
        responseSchema: listsListResponseSchema,
      }),
    create: (input) =>
      http.request({
        method: HttpMethod.POST,
        path: ListsPaths.CREATE,
        body: input,
        responseSchema: listsCreateResponseSchema,
      }),
    get: (id) =>
      http.request({
        method: HttpMethod.GET,
        path: ListsPaths.GET,
        pathParams: { id },
        responseSchema: listsGetResponseSchema,
      }),
    update: (id, input) =>
      http.request({
        method: HttpMethod.PATCH,
        path: ListsPaths.UPDATE,
        pathParams: { id },
        body: input,
        responseSchema: listsUpdateResponseSchema,
      }),
    delete: (id) =>
      http.request({
        method: HttpMethod.DELETE,
        path: ListsPaths.DELETE,
        pathParams: { id },
        responseSchema: noContentResponseSchema,
      }),
    addItem: (id, input) =>
      http.request({
        method: HttpMethod.POST,
        path: ListsPaths.ADD_ITEM,
        pathParams: { id },
        body: input,
        responseSchema: listsAddItemResponseSchema,
      }),
    getItems: (id) =>
      http.request({
        method: HttpMethod.GET,
        path: ListsPaths.GET_ITEMS,
        pathParams: { id },
        responseSchema: listsGetItemsResponseSchema,
      }),
    reorderItems: (id, input) =>
      http.request({
        method: HttpMethod.PUT,
        path: ListsPaths.REORDER_ITEMS,
        pathParams: { id },
        body: input,
        responseSchema: noContentResponseSchema,
      }),
    setVisibility: (id, input) =>
      http.request({
        method: HttpMethod.PUT,
        path: ListsPaths.SET_VISIBILITY,
        pathParams: { id },
        body: input,
        responseSchema: listsSetVisibilityResponseSchema,
      }),
    duplicate: (id, input = {}) =>
      http.request({
        method: HttpMethod.POST,
        path: ListsPaths.DUPLICATE,
        pathParams: { id },
        body: input,
        responseSchema: listsDuplicateResponseSchema,
      }),
  }
}
