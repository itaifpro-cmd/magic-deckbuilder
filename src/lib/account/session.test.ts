import { beforeEach, describe, expect, it, vi } from 'vitest'

/** minimal localStorage for the node test environment */
class MemStorage {
  m = new Map<string, string>()
  get length() {
    return this.m.size
  }
  key(i: number) {
    return [...this.m.keys()][i] ?? null
  }
  getItem(k: string) {
    return this.m.has(k) ? this.m.get(k)! : null
  }
  setItem(k: string, v: string) {
    this.m.set(k, String(v))
  }
  removeItem(k: string) {
    this.m.delete(k)
  }
  clear() {
    this.m.clear()
  }
}

const deck = (id: string) => ({ id, name: id, commanders: [], cards: [], side: [], maybe: [], createdAt: 1, updatedAt: 1, source: 'manual', tags: [] })
const persisted = (decks: unknown[]) => JSON.stringify({ state: { decks }, version: 2 })

let ls: MemStorage
async function load() {
  vi.resetModules()
  const data = await import('./accountData')
  const session = await import('./session')
  const { useDecks } = await import('@/store/decks')
  await useDecks.persist.rehydrate()
  return { data, session, useDecks }
}

beforeEach(() => {
  ls = new MemStorage()
  vi.stubGlobal('localStorage', ls)
})

describe('account data is never stored on the device', () => {
  it('decks are not written to localStorage', async () => {
    const { useDecks } = await load()
    useDecks.getState().createDeck({ name: 'x' })
    expect(ls.getItem('mf-decks')).toBeNull()
  })

  it('an old device copy is not shown, but kept for the account it belongs to', async () => {
    ls.setItem('mf-account-owner', 'u1')
    ls.setItem('mf-decks', persisted([deck('a')]))
    ls.setItem('mf-sync-u1', '{"a":1}')
    const { data, useDecks } = await load()
    expect(useDecks.getState().decks).toEqual([])
    expect(ls.getItem('mf-sync-u1')).toBeNull()
    expect((data.legacyData('u1')['mf-decks'] as { decks: unknown[] }).decks).toHaveLength(1)
    expect(data.legacyData('u2')).toEqual({})
    data.dropLegacy(['mf-decks'])
    expect(ls.getItem('mf-decks')).toBeNull()
  })

  it('sign-in keeps decks tried out while signed out; switching accounts drops the other one', async () => {
    const { session, useDecks } = await load()
    useDecks.getState().createDeck({ name: 'tried' })
    session.enterAccount('u1')
    expect(useDecks.getState().decks.map((d) => d.name)).toEqual(['tried'])
    session.enterAccount('u2')
    expect(useDecks.getState().decks).toEqual([])
  })

  it('sign-out removes the account data from memory', async () => {
    const { session, useDecks } = await load()
    session.enterAccount('u1')
    useDecks.getState().createDeck({ name: 'x' })
    session.leaveAccount()
    expect(useDecks.getState().decks).toEqual([])
  })

  it('deleting a deck records the deletion and keeps the deck for the Papierkorb', async () => {
    const { useDecks } = await load()
    const d = useDecks.getState().createDeck({ name: 'x' })
    useDecks.getState().deleteDeck(d.id)
    expect(useDecks.getState().deleted).toEqual([d.id])
    expect(useDecks.getState().trash.map((t) => t.deck.id)).toEqual([d.id])
    useDecks.getState().restoreDeck(d)
    expect(useDecks.getState().deleted).toEqual([])
    expect(useDecks.getState().decks.map((x) => x.id)).toEqual([d.id])
  })
})
