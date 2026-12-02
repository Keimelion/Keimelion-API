import { db } from '../../client.js'
import { affiliateClicks } from './affiliate-clicks.schema.js'

export interface InsertAffiliateClickInput {
  itemSourceId: string
  shopId: string | null
  isAffiliated: boolean
}

export async function insertAffiliateClick(input: InsertAffiliateClickInput): Promise<void> {
  await db.insert(affiliateClicks).values(input)
}
