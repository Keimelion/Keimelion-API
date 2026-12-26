import { HttpMethod } from '../../../enums/http.js'
import { adminStatsGetResponseSchema } from '../../../schemas/admin/stats/admin-daily-stats.js'
import type {
  AdminStatsGetQueryInput,
  AdminStatsGetResponseParsed,
} from '../../../schemas/admin/stats/admin-daily-stats.js'
import type { HttpClient } from '../../_core/http-client.js'
import { AdminStatsPaths } from './admin-stats.paths.js'

export interface AdminStatsClient {
  get(query?: AdminStatsGetQueryInput): Promise<AdminStatsGetResponseParsed>
}

export function createAdminStatsClient(http: HttpClient): AdminStatsClient {
  return {
    get: (query = {}) =>
      http.request({
        method: HttpMethod.GET,
        path: AdminStatsPaths.GET,
        query,
        responseSchema: adminStatsGetResponseSchema,
      }),
  }
}
