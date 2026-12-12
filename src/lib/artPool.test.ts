import { describe, expect, it } from 'vitest'
import { poolQuery } from './artPool'
import { buildQuery, defaultFilters, scryfallOrder } from './searchQuery'

describe('poolQuery', () => {
  it('searches special frames for several cards at once', () => {
    const q = poolQuery('special', ['sol ring', 'llanowar elves'])!
    expect(q).toContain('(!"sol ring" or !"llanowar elves")')
    expect(q).toContain('is:full')
    expect(q).toContain('border:borderless')
    expect(q).toContain('-set_type:memorabilia')
  })
  it('limits franchise lookups to the franchise sets', () => {
    const q = poolQuery('fr:avatar', ['sol ring'])!
    expect(q).toContain('e:tla')
    expect(q).toContain('e:tle')
  })
  it('returns null for an unknown franchise', () => {
    expect(poolQuery('fr:nope', ['x'])).toBeNull()
  })
})

describe('deck count sort', () => {
  it('restricts to commanders and asks Scryfall for the EDHREC order', () => {
    const f = { ...defaultFilters(), order: 'decks' as const, franchise: 'avatar' }
    expect(buildQuery(f)).toContain('is:commander')
    expect(scryfallOrder('decks')).toBe('edhrec')
    expect(scryfallOrder('name')).toBe('name')
  })
})
