import { describe, expect, it } from 'vitest'
import { scrapedPriceSchema } from '../../src/schemas/_shared/item-source-fields.js'

describe('scrapedPriceSchema', () => {
  it.each([
    ['1299.99', '1299.99'],
    [' 19,9 ', '19.9'],
    ['1 299,99', '1299.99'],
    ['1 299,99', '1299.99'],
    ['1 299,99', '1299.99'],
    ['1.299,99', '1299.99'],
    ['1,299.99', '1299.99'],
    ['1,299', '1299'],
    ['49', '49'],
  ])('reads the shop spelling %j as %j', (amount, expected) => {
    expect(scrapedPriceSchema.parse(amount)).toBe(expected)
  })

  it.each([
    ['an ambiguous dotted thousands amount', '1.299'],
    ['a currency symbol', '19,99 €'],
    ['three decimals', '19.999'],
    ['more than 8 digits', '123456789'],
    ['an empty string', ''],
  ])('rejects %s', (_case, amount) => {
    expect(scrapedPriceSchema.safeParse(amount).success).toBe(false)
  })
})
