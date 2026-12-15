import { describe, expect, it } from 'vitest'
import { isBestLook, poolQuery } from './artPool'
import type { ScryfallCard } from './scryfall'
import { buildQuery, defaultFilters, scryfallOrder } from './searchQuery'

describe('poolQuery', () => {
  it('searches special frames for several cards at once', () => {
    const q = poolQuery('special', ['sol ring', 'llanowar elves'])!
    expect(q).toContain('(!"sol ring" or !"llanowar elves")')
    expect(q).toContain('is:full')
    expect(q).toContain('border:borderless')
    expect(q).toContain('-set_type:memorabilia')
  })
  it('leaves out showcase frames and Secret Lair prints in the query', () => {
    const q = poolQuery('special', ['sol ring'])!
    expect(q).toContain('-frame:showcase')
    expect(q).toContain('-st:box')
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

describe('isBestLook', () => {
  const card = (p: Partial<ScryfallCard>) => ({ name: 'Sol Ring', lang: 'en', set_type: 'masters', border_color: 'black', ...p }) as ScryfallCard
  it('takes full art, borderless and extended art in the usual look', () => {
    expect(isBestLook(card({ border_color: 'borderless', full_art: true, promo_types: ['boosterfun'] }))).toBe(true)
    expect(isBestLook(card({ frame_effects: ['extendedart'] }))).toBe(true)
  })
  it('skips the normal frame', () => {
    expect(isBestLook(card({}))).toBe(false)
  })
  it('skips prints that look different: showcase, Secret Lair, textless, renamed, foreign, posters', () => {
    expect(isBestLook(card({ border_color: 'borderless', frame_effects: ['showcase'] }))).toBe(false)
    expect(isBestLook(card({ border_color: 'borderless', set_type: 'box' }))).toBe(false)
    expect(isBestLook(card({ full_art: true, textless: true }))).toBe(false)
    expect(isBestLook(card({ border_color: 'borderless', flavor_name: 'Hadoken' }))).toBe(false)
    expect(isBestLook(card({ border_color: 'borderless', lang: 'ja' }))).toBe(false)
    expect(isBestLook(card({ full_art: true, border_color: 'borderless', promo_types: ['poster'] }))).toBe(false)
  })
})
