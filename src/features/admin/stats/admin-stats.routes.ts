import { createFeatureRouter } from '../../../shared/types/app.js'
import { mountGetStats } from './endpoints/get-stats.js'

export const adminStatsRouter = createFeatureRouter()

mountGetStats(adminStatsRouter)
