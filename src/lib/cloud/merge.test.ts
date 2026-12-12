import { describe, expect, it } from 'vitest'
import { localDiff, mergeDecks } from './merge'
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

describe('mergeDecks', () => {
  it('first login: uploads local decks and downloads remote ones', () => {
    const r = mergeDecks([deck('a', 5)], [{ id: 'b', updatedAt: 7, deck: deck('b', 7) }], {})
    expect(r.upload.map((d) => d.id)).toEqual(['a'])
    expect(r.local.map((d) => d.id).sort()).toEqual(['a', 'b'])
    expect(r.localChanged).toBe(true)
    expect(r.meta.b).toBe(7)
  })

  it('newer side wins', () => {
    const r = mergeDecks([deck('a', 5, 'local'), deck('b', 9, 'local')], [
      { id: 'a', updatedAt: 8, deck: deck('a', 8, 'remote') },
      { id: 'b', updatedAt: 3, deck: deck('b', 3, 'remote') },
    ], { a: 5, b: 3 })
    expect(r.local.find((d) => d.id === 'a')!.name).toBe('remote')
    expect(r.local.find((d) => d.id === 'b')!.name).toBe('local')
    expect(r.upload.map((d) => d.id)).toEqual(['b'])
  })

  it('remote tombstone removes the local deck', () => {
    const r = mergeDecks([deck('a', 5)], [{ id: 'a', updatedAt: 6, deleted: true }], { a: 5 })
    expect(r.local).toEqual([])
    expect(r.meta.a).toBeUndefined()
  })

  it('local edit after remote deletion survives', () => {
    const r = mergeDecks([deck('a', 9)], [{ id: 'a', updatedAt: 6, deleted: true }], { a: 5 })
    expect(r.local.map((d) => d.id)).toEqual(['a'])
    expect(r.upload.map((d) => d.id)).toEqual(['a'])
  })

  it('deck deleted here since last sync becomes a tombstone', () => {
    const r = mergeDecks([], [{ id: 'a', updatedAt: 5, deck: deck('a', 5) }], { a: 5 }, ['a'])
    expect(r.tombstones).toEqual(['a'])
    expect(r.local).toEqual([])
  })

  it('deck changed remotely after local deletion comes back', () => {
    const r = mergeDecks([], [{ id: 'a', updatedAt: 8, deck: deck('a', 8) }], { a: 5 }, ['a'])
    expect(r.tombstones).toEqual([])
    expect(r.local.map((d) => d.id)).toEqual(['a'])
    expect(r.settled).toEqual(['a'])
  })

  it('an emptied local cache never deletes cloud decks', () => {
    // e.g. another tab overwrote the cache, or it was cleared – sync bookkeeping still knows the decks
    const remote = ['a', 'b', 'c'].map((id) => ({ id, updatedAt: 5, deck: deck(id, 5) }))
    const r = mergeDecks([deck('new', 9)], remote, { a: 5, b: 5, c: 5 })
    expect(r.tombstones).toEqual([])
    expect(r.local.map((d) => d.id).sort()).toEqual(['a', 'b', 'c', 'new'])
    expect(localDiff([deck('new', 9)], { a: 5, b: 5, c: 5 }).tombstones).toEqual([])
  })

  it('decks deleted on another device go to the recycle bin', () => {
    const r = mergeDecks([deck('a', 5)], [{ id: 'a', updatedAt: 6, deleted: true }], { a: 5 })
    expect(r.removed.map((d) => d.id)).toEqual(['a'])
  })

  it('only explicit deletions become tombstones', () => {
    expect(localDiff([deck('b', 1)], { a: 1, b: 1 }, ['a']).tombstones).toEqual(['a'])
    expect(localDiff([deck('b', 1)], { a: 1, b: 1 }, []).tombstones).toEqual([])
  })
})

describe('localDiff', () => {
  it('finds changed, new and deleted decks', () => {
    const r = localDiff([deck('a', 5), deck('b', 9), deck('c', 1)], { a: 5, b: 4, x: 3 }, ['x'])
    expect(r.upload.map((d) => d.id)).toEqual(['b', 'c'])
    expect(r.tombstones).toEqual(['x'])
  })
})

describe('first sync after signing in (account data was switched, bookkeeping empty)', () => {
  it('downloads the account, uploads tried-out decks and deletes nothing', async () => {
    const { mergeDecks } = await import('./merge')
    const mk = (id: string, t = 1) => ({ id, name: id, commanders: [], cards: [], side: [], maybe: [], createdAt: t, updatedAt: t, source: 'manual' as const, tags: [] })
    const r = mergeDecks([mk('tried', 5)], [{ id: 'cloud', updatedAt: 3, deleted: false, deck: mk('cloud', 3) }], {})
    expect(r.local.map((d) => d.id).sort()).toEqual(['cloud', 'tried'])
    expect(r.upload.map((d) => d.id)).toEqual(['tried'])
    expect(r.tombstones).toEqual([])
  })
})
