import type { PriceRangeParsed } from '@keimelion/sdk/schemas'
import type { ItemSource } from '../../db/entities/item-sources/item-sources.schema.js'

const PRICE_DECIMALS = 2

export type PricedSource = Pick<ItemSource, 'price' | 'currency'>

// Each item counts for its cheapest offer, like the "from" price on its card. Amounts are never converted:
// the range covers the currency most items are priced in.
export function computePriceRange(
  sourcesByItem: readonly (readonly PricedSource[])[],
): PriceRangeParsed | null {
  const pricesByCurrency = groupCheapestPricesByCurrency(sourcesByItem)
  const [main] = [...pricesByCurrency].sort(
    ([, firstPrices], [, secondPrices]) => secondPrices.length - firstPrices.length,
  )
  if (main === undefined) return null
  const [currency, prices] = main
  return {
    min: Math.min(...prices).toFixed(PRICE_DECIMALS),
    max: Math.max(...prices).toFixed(PRICE_DECIMALS),
    currency,
  }
}

function groupCheapestPricesByCurrency(
  sourcesByItem: readonly (readonly PricedSource[])[],
): Map<string, number[]> {
  const pricesByCurrency = new Map<string, number[]>()
  for (const sources of sourcesByItem) {
    for (const [currency, price] of findCheapestPriceByCurrency(sources)) {
      pricesByCurrency.set(currency, [...(pricesByCurrency.get(currency) ?? []), price])
    }
  }
  return pricesByCurrency
}

function findCheapestPriceByCurrency(sources: readonly PricedSource[]): Map<string, number> {
  const cheapestByCurrency = new Map<string, number>()
  for (const { price, currency } of sources) {
    if (price === null) continue
    const amount = Number(price)
    cheapestByCurrency.set(currency, Math.min(amount, cheapestByCurrency.get(currency) ?? amount))
  }
  return cheapestByCurrency
}
