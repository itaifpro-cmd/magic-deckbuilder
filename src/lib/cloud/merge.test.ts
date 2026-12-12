import { describe, expect, it } from 'vitest'
import { applySnapshot, legacyRescue } from './merge'
import type { Deck } from '@/store/decks'

const deck = (id: string, updatedAt: number, name = id): Deck => ({
  id,
  name,
  commanders: [],
  cards: [],
  side: [],
  maybe: [],
  createdAt: 0,
  updatedAt,
  source: 'manual',
  tags: [],
})
const live = (id: string, t: number, name = id) => ({ id, updatedAt: t, deck: deck(id, t, name) })
const none = new Set<string>()
const NOW = 1_000_000_000_000

describe('applySnapshot (the cloud is the only store)', () => {
  it('shows exactly the decks of the account', () => {
    const r = applySnapshot([], [live('a', 5), live('b', 7)], none, [], NOW)
    expect(r.decks.map((d) => d.id)).toEqual(['b', 'a'])
    expect(r.changed).toBe(true)
  })

  it('a deck edited here keeps the local version until it is written', () => {
    const r = applySnapshot([deck('a', 9, 'local')], [live('a', 5, 'remote')], new Set(['a']), [], NOW)
    expect(r.decks[0].name).toBe('local')
  })

  it('newer version from another device replaces the local one', () => {
    const r = applySnapshot([deck('a', 5, 'local')], [live('a', 8, 'remote')], none, [], NOW)
    expect(r.decks[0].name).toBe('remote')
  })

  it('never deletes anything in the cloud: a missing local deck is simply shown again', () => {
    const r = applySnapshot([deck('new', 9)], [live('a', 5), live('b', 5)], new Set(['new']), [], NOW)
    expect(r.decks.map((d) => d.id).sort()).toEqual(['a', 'b', 'new'])
  })

  it('a deck deleted here stays hidden until the deletion is written', () => {
    const r = applySnapshot([], [live('a', 5)], none, ['a'], NOW)
    expect(r.decks).toEqual([])
  })

  it('deleted decks with content go to the Papierkorb, old empty deletions do not', () => {
    const r = applySnapshot(
      [deck('a', 5)],
      [
        { id: 'a', updatedAt: NOW - 1000, deleted: true, deck: deck('a', 5) },
        { id: 'b', updatedAt: NOW - 1000, deleted: true },
        { id: 'c', updatedAt: NOW - 40 * 86400_000, deleted: true, deck: deck('c', 1) },
      ],
      none,
      [],
      NOW,
    )
    expect(r.decks).toEqual([])
    expect(r.trash.map((t) => t.deck.id)).toEqual(['a'])
  })

  it('a restored deck is not in the Papierkorb while its upload is pending', () => {
    const r = applySnapshot([deck('a', NOW)], [{ id: 'a', updatedAt: NOW - 1000, deleted: true, deck: deck('a', 5) }], new Set(['a']), [], NOW)
    expect(r.decks.map((d) => d.id)).toEqual(['a'])
    expect(r.trash).toEqual([])
  })
})

describe('legacyRescue (copies older versions left on a device)', () => {
  it('brings back decks the account lost or only knows as empty deletion', () => {
    const r = legacyRescue([deck('a', 5), deck('b', 5), deck('c', 5), deck('d', 9)], [], [
      { id: 'a', updatedAt: 10, deleted: true },
      live('c', 5),
      live('d', 6),
    ])
    expect(r.revive.map((d) => d.id).sort()).toEqual(['a', 'b'])
    expect(r.newer.map((d) => d.id)).toEqual(['d'])
  })

  it('respects a deletion that kept the deck (deleted on purpose)', () => {
    const r = legacyRescue([deck('a', 5)], [], [{ id: 'a', updatedAt: 10, deleted: true, deck: deck('a', 5) }])
    expect(r.revive).toEqual([])
  })

  it('deleted decks of the device copy go to the Papierkorb', () => {
    const r = legacyRescue([], [{ deck: deck('x', 3), deletedAt: 4 }], [{ id: 'x', updatedAt: 10, deleted: true }])
    expect(r.trash.map((t) => t.deck.id)).toEqual(['x'])
  })
})
