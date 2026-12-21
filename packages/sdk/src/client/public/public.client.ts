import { HttpMethod } from '../../enums/http.js'
import { publicListsGetResponseSchema } from '../../schemas/public/get-public-list.js'
import type { PublicListsGetResponseParsed } from '../../schemas/public/get-public-list.js'
import { inspirationListsListResponseSchema } from '../../schemas/public/list-inspiration-lists.js'
import type { InspirationListsListResponseParsed } from '../../schemas/public/list-inspiration-lists.js'
import { RequestAuthMode } from '../_core/http-client.js'
import type { HttpClient } from '../_core/http-client.js'
import { PublicPaths } from './public.paths.js'

export interface PublicClient {
  getList(slug: string): Promise<PublicListsGetResponseParsed>
  listInspirationLists(): Promise<InspirationListsListResponseParsed>
}

export function createPublicClient(http: HttpClient): PublicClient {
  return {
    getList: (slug) =>
      http.request({
        method: HttpMethod.GET,
        path: PublicPaths.GET_LIST,
        pathParams: { slug },
        auth: RequestAuthMode.NONE,
        responseSchema: publicListsGetResponseSchema,
      }),
    listInspirationLists: () =>
      http.request({
        method: HttpMethod.GET,
        path: PublicPaths.LIST_INSPIRATION_LISTS,
        auth: RequestAuthMode.NONE,
        responseSchema: inspirationListsListResponseSchema,
      }),
  }
}
