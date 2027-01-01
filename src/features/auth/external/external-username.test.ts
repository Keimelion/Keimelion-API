import { describe, expect, it } from 'vitest'
import { USERNAME_MAX_LENGTH, usernameSchema } from '@keimelion/sdk/schemas'
import { buildUsernameCandidates } from './external-username.js'

describe('buildUsernameCandidates', () => {
  it('tries the first name, then the first name with four digits, then no username', () => {
    const [firstName, withDigits, fallback, ...others] = buildUsernameCandidates('Zoé')

    expect(firstName).toBe('Zoé')
    expect(withDigits).toMatch(/^Zoé\d{4}$/)
    expect(fallback).toBeNull()
    expect(others).toEqual([])
  })

  it.each([
    ['Jean Pierre', 'Jean-Pierre'],
    ["D'Angelo", 'D-Angelo'],
    [' J. P. ', 'J-P'],
    ['Léa 🌸', 'Léa'],
    ['Zoe\u0301', 'Zoé'],
    ['Мария', 'Мария'],
  ])('turns %j into the valid username %j', (firstName, username) => {
    expect(buildUsernameCandidates(firstName)[0]).toBe(username)
    expect(usernameSchema.parse(username)).toBe(username)
  })

  it.each([null, '', '🌸', '...', 'प्रिया'])(
    'leaves the username empty rather than mangling %j',
    (firstName) => {
      expect(buildUsernameCandidates(firstName)).toEqual([null])
    },
  )

  it('keeps every candidate within the username length limit', () => {
    const candidates = buildUsernameCandidates('a'.repeat(USERNAME_MAX_LENGTH * 2))

    expect(candidates[1]).toHaveLength(USERNAME_MAX_LENGTH)
    expect(usernameSchema.safeParse(candidates[1]).success).toBe(true)
  })
})
