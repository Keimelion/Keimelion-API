import { findItemSourceOnLiveListWithShop } from './public-item-sources.repository.js'
import { insertAffiliateClick } from '../../db/entities/affiliate-clicks/affiliate-clicks.repository.js'
import type { InsertAffiliateClickInput } from '../../db/entities/affiliate-clicks/affiliate-clicks.repository.js'
import { readErrorName } from '../../shared/utils/error.js'
import { logger } from '../../shared/utils/logger.js'
import { resolveItemSourceDestination } from '../affiliate/affiliate.service.js'

const CLICK_RECORDING_FAILED_EVENT = 'affiliate_click_recording_failed'

// Resolves null when the source does not exist, is only on deleted lists, or has no URL a visitor can be redirected to.
export async function clickItemSource(itemSourceId: string): Promise<string | null> {
  const source = await findItemSourceOnLiveListWithShop(itemSourceId)
  if (!source) return null

  const destination = resolveItemSourceDestination(source)
  if (destination === null) return null

  void recordClick({
    itemSourceId: source.id,
    shopId: source.shopId,
    isAffiliated: destination.isAffiliated,
  })
  return destination.url
}

// The redirect never waits for the insert and a failed insert never fails it.
async function recordClick(click: InsertAffiliateClickInput): Promise<void> {
  try {
    await insertAffiliateClick(click)
  } catch (error) {
    logger.error({
      event: CLICK_RECORDING_FAILED_EVENT,
      itemSourceId: click.itemSourceId,
      errorName: readErrorName(error),
    })
  }
}
