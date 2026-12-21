import { createFeatureRouter } from '../../../shared/types/app.js'
import { mountBanUser } from './endpoints/ban-user.js'
import { mountUnbanUser } from './endpoints/unban-user.js'

export const adminBanRouter = createFeatureRouter()

mountBanUser(adminBanRouter)
mountUnbanUser(adminBanRouter)
