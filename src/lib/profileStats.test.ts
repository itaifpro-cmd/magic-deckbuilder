import { describe, expect, it } from 'vitest'
import { creatureTypesOf, profileStats } from './profileStats'
import type { Deck, DeckCard } from '@/store/decks'

const card = (name: string, typeLine: string, extra: Partial<DeckCard> = {}): DeckCard => ({ id: name, name, qty: 1, typeLine, cmc: 2, colorIdentity: [], set: 'abc', rarity: 'rare', ...extra })
const deck = (id: string, commander: DeckCard, cards: DeckCard[], extra: Partial<Deck> = {}): Deck => ({
  id, name: id, commanders: [commander], cards, maybe: [], createdAt: 0, updatedAt: 0, source: 'manual', tags: [], ...extra,
}) as Deck

describe('profileStats', () => {
  it('reads creature types from the front face', () => {
    expect(creatureTypesOf('Legendary Creature — Elf Druid')).toEqual(['Elf', 'Druid'])
    expect(creatureTypesOf('Instant // Creature — Elf')).toEqual([])
    expect(creatureTypesOf('Artifact')).toEqual([])
  })

  it('counts types, eras, brackets and untried colours', () => {
    const a = deck('a', card('Elf Lord', 'Legendary Creature — Elf', { colorIdentity: ['G'] }), [
      card('Elf A', 'Creature — Elf', { releasedAt: '1998-01-01' }),
      card('Bolt', 'Instant', { cmc: 1, releasedAt: '2021-01-01', set: 'sld' }),
      card('Forest', 'Basic Land — Forest', { cmc: 0, qty: 30 }),
    ], { bracket: 2 })
    const b = deck('b', card('Angel', 'Legendary Creature — Angel', { colorIdentity: ['W', 'U'] }), [card('Elf B', 'Creature — Elf Warrior', { custom: 'x' })])
    const s = profileStats([a, b], (d) => d.bracket ?? 3)
    expect(s.decks).toBe(2)
    expect(s.creatureTypes[0]).toMatchObject({ type: 'Elf', decks: 2 })
    expect(s.brackets).toMatchObject({ 2: 1, 3: 1 })
    expect(s.avgMv).toBeCloseTo((2 + 1 + 2) / 3)
    expect(s.typeMix.find((t) => t.key === 'land')!.share).toBeCloseTo(30 / 33)
    expect(s.secretLair).toBe(1)
    expect(s.ownArtworks).toBe(1)
    expect(s.eras.find((e) => e.key === 'retro')!.share).toBeGreaterThan(0)
    expect(s.untriedColors.some((c) => c.key === 'WU')).toBe(false)
    expect(s.untriedColors.some((c) => c.key === 'UB')).toBe(true)
  })
})
