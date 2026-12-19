import { and, eq, gt, isNull, lt } from 'drizzle-orm'
import { db } from '../../client.js'
import type { DbTransaction } from '../../client.js'
import { extensionCodes } from './extension-codes.schema.js'

interface NewExtensionCode {
  userId: string
  codeHash: string
  expiresAt: Date
}

export async function insertExtensionCode(code: NewExtensionCode): Promise<void> {
  await db.insert(extensionCodes).values(code)
}

// Marks the code used and returns its owner, in one statement: two exchanges racing on the same
// code cannot both win. Null for an unknown, used or expired code.
export async function consumeExtensionCode(codeHash: string, now: Date): Promise<string | null> {
  const [consumed] = await db
    .update(extensionCodes)
    .set({ usedAt: now })
    .where(
      and(
        eq(extensionCodes.codeHash, codeHash),
        isNull(extensionCodes.usedAt),
        gt(extensionCodes.expiresAt, now),
      ),
    )
    .returning({ userId: extensionCodes.userId })
  return consumed?.userId ?? null
}

export async function deleteExpiredExtensionCodes(): Promise<number> {
  const deleted = await db
    .delete(extensionCodes)
    .where(lt(extensionCodes.expiresAt, new Date()))
    .returning({ id: extensionCodes.id })
  return deleted.length
}

export async function deleteAllUserExtensionCodes(
  userId: string,
  tx?: DbTransaction,
): Promise<void> {
  const client = tx ?? db
  await client.delete(extensionCodes).where(eq(extensionCodes.userId, userId))
}
