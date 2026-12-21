import { z } from 'zod'
import { logger } from '../../shared/utils/logger.js'
import { promoteInspirationAccount } from './promote-inspiration-account.js'

// `npm run inspiration:promote -- <user uuid>`
// In the API container: `node dist/db/scripts/promote-inspiration-account.cli.js <user uuid>`
const parsedUserId = z.guid().safeParse(process.argv[2])
if (!parsedUserId.success) {
  logger.error('Promote inspiration account CLI: pass the account uuid as the first argument')
  process.exit(1)
}

try {
  const promotion = await promoteInspirationAccount(parsedUserId.data)
  if (promotion === null) {
    logger.error({ userId: parsedUserId.data }, 'Promote inspiration account CLI: no such account')
    process.exit(1)
  }
  logger.info(
    { userId: parsedUserId.data, ...promotion },
    'Promote inspiration account CLI completed',
  )
  process.exit(0)
} catch (error) {
  logger.error({ error }, 'Promote inspiration account CLI failed')
  process.exit(1)
}
