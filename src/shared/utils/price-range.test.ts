import { describe, expect, it } from 'vitest'
import { computePriceRange } from './price-range.js'

describe('computePriceRange', () => {
  it('goes from the cheapest to the dearest item, each at its lowest offer', () => {
    const range = computePriceRange([
      [
        { price: '89.00', currency: 'EUR' },
        { price: '140.00', currency: 'EUR' },
      ],
      [{ price: '9.50', currency: 'EUR' }],
      [{ price: '34.00', currency: 'EUR' }],
    ])

    expect(range).toEqual({ min: '9.50', max: '89.00', currency: 'EUR' })
  })

  it('ignores offers without a price', () => {
    const range = computePriceRange([
      [{ price: null, currency: 'EUR' }],
      [{ price: '12.00', currency: 'EUR' }],
      [],
    ])

    expect(range).toEqual({ min: '12.00', max: '12.00', currency: 'EUR' })
  })

  it('keeps the currency most items are priced in, never mixing two', () => {
    const range = computePriceRange([
      [{ price: '1.00', currency: 'USD' }],
      [{ price: '20.00', currency: 'EUR' }],
      [{ price: '40.00', currency: 'EUR' }],
    ])

    expect(range).toEqual({ min: '20.00', max: '40.00', currency: 'EUR' })
  })

  it('is null when nothing has a price', () => {
    expect(computePriceRange([])).toBeNull()
    expect(computePriceRange([[{ price: null, currency: 'EUR' }]])).toBeNull()
  })
})
