import { describe, expect, it } from 'vitest'
import { deckVisibility } from '@/store/decks'
import { sharedPayload } from './sync'

describe('deck visibility', () => {
  it('derives private / link / public', () => {
    expect(deckVisibility({})).toBe('private')
    expect(deckVisibility({ shareId: 'x' })).toBe('link')
    expect(deckVisibility({ shareId: 'x', listed: true })).toBe('public')
  })
  it('marks public decks as listed in the snapshot, without share fields in the deck json', () => {
    const deck = { id: 'd1', name: 'Test', commanders: [], cards: [], maybe: [], createdAt: 1, updatedAt: 2, source: 'manual' as const, tags: [], shareId: 's1', listed: true }
    const p = sharedPayload(deck, { uid: 'u1', name: 'Tester' } as never)
    expect(p.listed).toBe(true)
    const json = JSON.parse(p.json)
    expect(json.shareId).toBeUndefined()
    expect(json.listed).toBeUndefined()
    expect(sharedPayload({ ...deck, listed: undefined }, { uid: 'u1', name: 'T' } as never).listed).toBe(false)
  })
})
