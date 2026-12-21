import { HttpMethod } from '../../enums/http.js'
import { inspirationListsGetFeaturedResponseSchema } from '../../schemas/public/get-featured-inspiration-list.js'
import type { InspirationListsGetFeaturedResponseParsed } from '../../schemas/public/get-featured-inspiration-list.js'
import { publicListsGetResponseSchema } from '../../schemas/public/get-public-list.js'
import type { PublicListsGetResponseParsed } from '../../schemas/public/get-public-list.js'
import { inspirationListsListResponseSchema } from '../../schemas/public/list-inspiration-lists.js'
import type {
  InspirationListsListQueryInput,
  InspirationListsListResponseParsed,
} from '../../schemas/public/list-inspiration-lists.js'
import { inspirationOccasionsListResponseSchema } from '../../schemas/public/list-inspiration-occasions.js'
import type { InspirationOccasionsListResponseParsed } from '../../schemas/public/list-inspiration-occasions.js'
import { RequestAuthMode } from '../_core/http-client.js'
import type { HttpClient } from '../_core/http-client.js'
import { PublicPaths } from './public.paths.js'

export interface PublicClient {
  getList(slug: string): Promise<PublicListsGetResponseParsed>
  listInspirationLists(
    query?: InspirationListsListQueryInput,
  ): Promise<InspirationListsListResponseParsed>
  listInspirationOccasions(): Promise<InspirationOccasionsListResponseParsed>
  getFeaturedInspirationList(): Promise<InspirationListsGetFeaturedResponseParsed>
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
    listInspirationLists: (query = {}) =>
      http.request({
        method: HttpMethod.GET,
        path: PublicPaths.LIST_INSPIRATION_LISTS,
        query,
        auth: RequestAuthMode.NONE,
        responseSchema: inspirationListsListResponseSchema,
      }),
    listInspirationOccasions: () =>
      http.request({
        method: HttpMethod.GET,
        path: PublicPaths.LIST_INSPIRATION_OCCASIONS,
        auth: RequestAuthMode.NONE,
        responseSchema: inspirationOccasionsListResponseSchema,
      }),
    getFeaturedInspirationList: () =>
      http.request({
        method: HttpMethod.GET,
        path: PublicPaths.GET_FEATURED_INSPIRATION_LIST,
        auth: RequestAuthMode.NONE,
        responseSchema: inspirationListsGetFeaturedResponseSchema,
      }),
  }
}
