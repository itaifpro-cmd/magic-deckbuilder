import { describe, expect, it } from 'vitest'
import { combosCompletedBy, combosInDeck, estimateBracket, rangeLabel, type BracketSignals, type DeckCombo } from './bracket'
import type { EdhrecColorCombo } from './edhrec'
import type { DeckCard } from '@/store/decks'

const card = (name: string): DeckCard => ({ id: name, name, qty: 1, typeLine: 'Artifact', cmc: 1, colorIdentity: [], set: 'tst', rarity: 'rare' })
const cards = (n: number, prefix = 'GC') => Array.from({ length: n }, (_, i) => card(`${prefix} ${i + 1}`))
const combo = (names: string[], vote?: string, early?: number): DeckCombo => ({ cards: names, results: ['Infinite mana'], vote, early, count: 100, url: 'https://edhrec.com/combos/x' })
const signals = (p: Partial<BracketSignals> = {}): BracketSignals => ({ gameChangers: [], fastMana: [], landDenial: [], extraTurns: [], combos: [], combosChecked: true, ...p })

describe('estimateBracket', () => {
  it('nothing restricting → 1–2', () => {
    const e = estimateBracket(signals())
    expect(e.bracket).toBe(2)
    expect(e.range).toEqual([1, 2])
    expect(rangeLabel(e)).toBe('1–2')
    expect(e.reasons[0].kind).toBe('none')
  })

  it('1–3 Game Changers → 3, 4–6 → 4, more → 5', () => {
    expect(estimateBracket(signals({ gameChangers: cards(3) })).bracket).toBe(3)
    expect(estimateBracket(signals({ gameChangers: cards(4) })).bracket).toBe(4)
    expect(estimateBracket(signals({ gameChangers: cards(6) })).bracket).toBe(4)
    expect(estimateBracket(signals({ gameChangers: cards(7) })).bracket).toBe(5)
  })

  it('Fast Mana Game Changers: none in 3, up to three in 4', () => {
    const fm = cards(1, 'Mox')
    expect(estimateBracket(signals({ gameChangers: fm, fastMana: fm })).bracket).toBe(4)
    const four = cards(4, 'Mox')
    expect(estimateBracket(signals({ gameChangers: four, fastMana: four })).bracket).toBe(5)
  })

  it('mass land denial → 5', () => {
    expect(estimateBracket(signals({ landDenial: [card('Armageddon')] })).bracket).toBe(5)
  })

  it('a single extra turn is fine, three or more → 4', () => {
    const one = estimateBracket(signals({ extraTurns: [card('Time Warp')] }))
    expect(one.range).toEqual([1, 2])
    expect(one.reasons.some((r) => r.kind === 'turns')).toBe(true)
    expect(estimateBracket(signals({ extraTurns: cards(3, 'Turn') })).bracket).toBe(4)
  })

  it('two-card combos → 4 (also late ones), harmless and 3+ card combos do not restrict', () => {
    expect(estimateBracket(signals({ combos: [combo(['A', 'B'], '4-5')] })).bracket).toBe(4)
    expect(estimateBracket(signals({ combos: [combo(['A', 'B'], undefined, 0.8)] })).bracket).toBe(4)
    expect(estimateBracket(signals({ combos: [combo(['A', 'B'], '3')] })).bracket).toBe(4)
    expect(estimateBracket(signals({ combos: [combo(['A', 'B'], 'any')] })).range).toEqual([1, 2])
    expect(estimateBracket(signals({ combos: [combo(['A', 'B', 'C'], '4-5')] })).range).toEqual([1, 2])
  })

  it('several Game Changers plus a fast combo → 4–5', () => {
    const e = estimateBracket(signals({ gameChangers: cards(5), combos: [combo(['A', 'B'], '4-5')] }))
    expect(e.range).toEqual([4, 5])
    expect(rangeLabel(e)).toBe('4–5')
  })
})

const edh = (names: string[], count = 10): EdhrecColorCombo => ({ cards: names, ids: names.map(() => undefined), results: [], count, url: `https://edhrec.com/combos/${names.join('-')}` })

describe('combo matching', () => {
  const list = [edh(['Thassa\'s Oracle', 'Demonic Consultation'], 50), edh(['Dramatic Reversal', 'Isochron Scepter', 'Sol Ring'], 5), edh(['Kiki-Jiki, Mirror Breaker', 'Zealous Conscripts'], 20)]

  it('finds complete combos (case-insensitive, front face), two-card first', () => {
    const found = combosInDeck(['thassa\'s oracle', 'Demonic Consultation', 'Dramatic Reversal', 'Isochron Scepter', 'Sol Ring', 'Zealous Conscripts'], list)
    expect(found.map((c) => c.cards.length)).toEqual([2, 3])
    expect(found[0].cards[0]).toBe('Thassa\'s Oracle')
  })

  it('does not report duplicates', () => {
    expect(combosInDeck(['Thassa\'s Oracle', 'Demonic Consultation'], [...list, edh(['Demonic Consultation', 'Thassa\'s Oracle'])])).toHaveLength(1)
  })

  it('knows which card would complete a two-card combo', () => {
    expect(combosCompletedBy('Kiki-Jiki, Mirror Breaker', ['Zealous Conscripts'], list)).toHaveLength(1)
    expect(combosCompletedBy('Kiki-Jiki, Mirror Breaker', ['Sol Ring'], list)).toHaveLength(0)
  })
})
