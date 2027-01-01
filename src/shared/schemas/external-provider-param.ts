import { z } from 'zod'
import { EXTERNAL_PROVIDER_VALUES } from '@keimelion/sdk/enums'

export const externalProviderParamSchema = z.object({ provider: z.enum(EXTERNAL_PROVIDER_VALUES) })
