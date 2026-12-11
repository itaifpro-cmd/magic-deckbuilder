import { describe, expect, it } from 'vitest'
import { isAllowedOrigin, normalizeDeck } from './index'

describe('normalizeDeck', () => {
  it('keeps commanders, cards per type and the original link', () => {
    const d = normalizeDeck('abc123', {
      header: 'Deck with Atraxa',
      url: 'https://www.moxfield.com/decks/xyz',
      deck: {
        commander: ["Atraxa, Praetors' Voice"],
        commander_v2: [["Atraxa, Praetors' Voice", 1]],
        cards: { Creature: [['Llanowar Elves', 1], ['', 1], ['Bad', 0]], Land: [['Forest', 12]], Empty: [] },
      },
    })
    expect(d).toMatchObject({
      hash: 'abc123',
      header: 'Deck with Atraxa',
      commanders: ["Atraxa, Praetors' Voice"],
      cards: { Creature: [['Llanowar Elves', 1]], Land: [['Forest', 12]] },
      sourceUrl: 'https://www.moxfield.com/decks/xyz',
    })
  })

  it('falls back to the plain commander list and rejects payloads without cards', () => {
    expect(normalizeDeck('h', { deck: { commander: ['A', 'B'], cards: { Land: [['Island', 1]] } } })?.commanders).toEqual(['A', 'B'])
    expect(normalizeDeck('h', { deck: { cards: {} } })).toBeNull()
    expect(normalizeDeck('h', { error: 'x' })).toBeNull()
    expect(normalizeDeck('h', null)).toBeNull()
  })
})

describe('isAllowedOrigin', () => {
  const list = 'https://commandzone.web.app, http://localhost:*'
  it('matches exact origins and any port for ":*"', () => {
    expect(isAllowedOrigin('https://commandzone.web.app', list)).toBe(true)
    expect(isAllowedOrigin('http://localhost:5173', list)).toBe(true)
    expect(isAllowedOrigin('http://localhost:5173.evil.com', list)).toBe(false)
    expect(isAllowedOrigin('https://evil.com', list)).toBe(false)
    expect(isAllowedOrigin(null, list)).toBe(false)
  })
})
