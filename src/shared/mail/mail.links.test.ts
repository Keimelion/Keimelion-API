import { describe, expect, it } from 'vitest'
import { privacyPolicyLink } from './mail.links.js'

describe('privacyPolicyLink', () => {
  it.each([
    ['fr', 'Politique de confidentialité', 'https://app.keimelion.test/fr/legal#privacy'],
    ['en', 'Privacy policy', 'https://app.keimelion.test/en/legal#privacy'],
  ] as const)('points the %s emails to the web app legal page', (locale, label, url) => {
    expect(privacyPolicyLink(locale)).toEqual({ label, url })
  })
})
