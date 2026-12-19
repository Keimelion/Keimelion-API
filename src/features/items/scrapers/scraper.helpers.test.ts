import { describe, it, expect } from 'vitest'
import {
  listFoundFields,
  parseJsonLdProduct,
  parseTitleTag,
  resolveHttpsUrl,
  toBlockedScrapeResult,
  toScrapeResult,
} from './scraper.helpers.js'

const EMPTY_PRODUCT = { title: null, priceAmount: null, priceCurrency: null, imageUrl: null }

function jsonLdScript(value: unknown): string {
  return `<script type="application/ld+json">${JSON.stringify(value)}</script>`
}

describe('parseJsonLdProduct', () => {
  it('reads name, first image and first offer of a top-level Product', () => {
    const html = jsonLdScript({
      '@type': 'Product',
      name: '  Casque  ',
      image: ['https://cdn.shop.example/1.jpg', 'https://cdn.shop.example/2.jpg'],
      offers: { '@type': 'Offer', price: 49.99, priceCurrency: 'EUR' },
    })

    expect(parseJsonLdProduct(html)).toEqual({
      title: 'Casque',
      priceAmount: '49.99',
      priceCurrency: 'EUR',
      imageUrl: 'https://cdn.shop.example/1.jpg',
    })
  })

  it.each([
    { case: 'a string', image: 'https://cdn.shop.example/a.jpg' },
    {
      case: 'an ImageObject url',
      image: { '@type': 'ImageObject', url: 'https://cdn.shop.example/a.jpg' },
    },
    { case: 'an ImageObject contentUrl', image: { contentUrl: 'https://cdn.shop.example/a.jpg' } },
    { case: 'an array of ImageObject', image: [{ url: 'https://cdn.shop.example/a.jpg' }] },
  ])('reads the image given as $case', ({ image }) => {
    expect(parseJsonLdProduct(jsonLdScript({ '@type': 'Product', image }))?.imageUrl).toBe(
      'https://cdn.shop.example/a.jpg',
    )
  })

  it.each([
    { case: 'an offers array', offers: [{ price: '12.00', priceCurrency: 'EUR' }, { price: '1' }] },
    {
      case: 'an AggregateOffer',
      offers: { '@type': 'AggregateOffer', lowPrice: 12, priceCurrency: 'EUR' },
    },
  ])('reads the price from $case', ({ offers }) => {
    const product = parseJsonLdProduct(jsonLdScript({ '@type': 'Product', offers }))

    expect(product?.priceAmount).toMatch(/^12(\.00)?$/)
    expect(product?.priceCurrency).toBe('EUR')
  })

  it.each([
    {
      case: 'in a top-level array',
      value: [{ '@type': 'Organization' }, { '@type': 'Product', name: 'Lamp' }],
    },
    {
      case: 'in an @graph',
      value: { '@graph': [{ '@type': 'WebPage' }, { '@type': 'Product', name: 'Lamp' }] },
    },
    {
      case: 'as a mainEntity',
      value: { '@type': 'ItemPage', mainEntity: { '@type': 'Product', name: 'Lamp' } },
    },
    { case: 'with an array @type', value: { '@type': ['Product', 'Thing'], name: 'Lamp' } },
  ])('finds the Product $case', ({ value }) => {
    expect(parseJsonLdProduct(jsonLdScript(value))?.title).toBe('Lamp')
  })

  it('skips invalid JSON, non JSON-LD scripts and non-Product nodes to reach the next block', () => {
    const html = [
      '<script type="application/ld+json">{"@type": "Product", </script>',
      '<script>var product = {"@type":"Product","name":"inline"}</script>',
      jsonLdScript({ '@type': 'BreadcrumbList', name: 'Breadcrumb' }),
      '<SCRIPT TYPE=" Application/LD+JSON ">{"@type":"Product","name":"Lamp"}</SCRIPT>',
    ].join('')

    expect(parseJsonLdProduct(html)?.title).toBe('Lamp')
  })

  it('keeps the readable fields when others have an unexpected shape', () => {
    const html = jsonLdScript({
      '@type': 'Product',
      name: { text: 'not a string' },
      image: [42],
      offers: { price: { amount: 1 }, priceCurrency: 'EUR' },
    })

    expect(parseJsonLdProduct(html)).toEqual({ ...EMPTY_PRODUCT, priceCurrency: 'EUR' })
  })

  it('decodes HTML entities a template left in the name', () => {
    const html = jsonLdScript({ '@type': 'Product', name: 'Caf&#233; &amp; th&eacute;' })

    expect(parseJsonLdProduct(html)?.title).toBe('Café & th&eacute;')
  })

  it('returns null without a Product, or when it is nested deeper than the search goes', () => {
    const tooDeep = {
      '@graph': [{ '@graph': [{ '@graph': [{ '@type': 'Product', name: 'Lamp' }] }] }],
    }

    expect(parseJsonLdProduct('<p>No JSON-LD</p>')).toBeNull()
    expect(parseJsonLdProduct(jsonLdScript({ '@type': 'Organization' }))).toBeNull()
    expect(parseJsonLdProduct(jsonLdScript(tooDeep))).toBeNull()
  })

  it('stays fast on a huge JSON-LD block and on many unterminated script tags', () => {
    const huge = jsonLdScript({
      '@graph': [
        ...Array.from({ length: 100_000 }, () => ({ '@type': 'Thing' })),
        { '@type': 'Product', name: 'Lamp' },
      ],
    })
    const hostile = '<script type="application/ld+json" data-x=\'"'.repeat(50_000)

    const startedAt = performance.now()

    expect(parseJsonLdProduct(huge)?.title).toBe('Lamp')
    expect(parseJsonLdProduct(hostile)).toBeNull()
    expect(performance.now() - startedAt).toBeLessThan(1000)
  })
})

describe('parseTitleTag', () => {
  it('reads the first title, decodes entities and trims it', () => {
    expect(
      parseTitleTag('<title lang="fr">\n  Th&#233;i&#xE8;re &amp; tasses </title><title>2</title>'),
    ).toBe('Théière & tasses')
  })

  it('returns null for a missing, empty or unterminated title', () => {
    expect(parseTitleTag('<head></head>')).toBeNull()
    expect(parseTitleTag('<title>   </title>')).toBeNull()
    expect(parseTitleTag('<title>Never closed')).toBeNull()
  })
})

describe('resolveHttpsUrl', () => {
  const base = new URL('https://shop.example/p/42')

  it('resolves a relative URL against the page and keeps only https', () => {
    expect(resolveHttpsUrl('/img/a.png', base)).toBe('https://shop.example/img/a.png')
    expect(resolveHttpsUrl('//cdn.shop.example/a.png', base)).toBe('https://cdn.shop.example/a.png')
    expect(resolveHttpsUrl('http://cdn.shop.example/a.png', base)).toBeNull()
    expect(resolveHttpsUrl('data:image/png;base64,AAAA', base)).toBeNull()
    expect(resolveHttpsUrl(null, base)).toBeNull()
  })
})

describe('scrape results', () => {
  it('is ok when at least one field was found, empty otherwise', () => {
    expect(
      toScrapeResult({ ...EMPTY_PRODUCT, imageUrl: 'https://cdn.shop.example/a.png' }).outcome,
    ).toBe('ok')
    expect(toScrapeResult(EMPTY_PRODUCT).outcome).toBe('empty')
  })

  it('lists the fields found', () => {
    expect(listFoundFields({ ...EMPTY_PRODUCT, title: 'Lamp', priceAmount: '5' })).toEqual([
      'title',
      'priceAmount',
    ])
  })

  it('carries the shop product id of a blocked result', () => {
    expect(toBlockedScrapeResult('B08N5WRWNW')).toEqual({
      outcome: 'blocked',
      product: EMPTY_PRODUCT,
      shopProductId: 'B08N5WRWNW',
    })
  })
})
