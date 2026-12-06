import { describe, it, expect } from 'vitest'
import { SITE_SCRAPERS } from './scrapers.registry.js'

const DOMAIN_REGEX = /^(?!www\.)[a-z\d-]+(?:\.[a-z\d-]+)+$/

describe('SITE_SCRAPERS', () => {
  it('registers the Amazon, Cdiscount and Fnac scrapers', () => {
    expect(SITE_SCRAPERS.map((scraper) => scraper.name)).toEqual(['amazon', 'cdiscount', 'fnac'])
  })

  it('claims each domain once, lowercase and without www.', () => {
    const domains = SITE_SCRAPERS.flatMap((scraper) => scraper.domains)

    expect(new Set(domains).size).toBe(domains.length)
    domains.forEach((domain) => {
      expect(domain).toMatch(DOMAIN_REGEX)
    })
  })
})
