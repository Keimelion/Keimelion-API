import type { DbTransaction } from '../../db/client.js'
import { deleteAllUserAccessTokens } from '../../db/entities/access-tokens/access-tokens.repository.js'
import { deleteAllUserRefreshTokens } from '../../db/entities/refresh-tokens/refresh-tokens.repository.js'
import { deleteAllUserExtensionCodes } from '../../db/entities/extension-codes/extension-codes.repository.js'

export async function revokeAllUserSessions(userId: string, tx?: DbTransaction): Promise<void> {
  await deleteAllUserAccessTokens(userId, tx)
  await deleteAllUserRefreshTokens(userId, tx)
  await deleteAllUserExtensionCodes(userId, tx)
}
