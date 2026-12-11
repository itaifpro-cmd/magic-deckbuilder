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
  const { usePrints } = await import('@/store/prints')
  await useDecks.persist.rehydrate()
  return { data, session, useDecks, usePrints }
}

beforeEach(() => {
  ls = new MemStorage()
  vi.stubGlobal('localStorage', ls)
})

describe('account data on this device', () => {
  it('discards local-only data from before accounts were required', async () => {
    ls.setItem('mf-decks', persisted([deck('a')]))
    ls.setItem('mf-settings', '{"state":{"currency":"usd"}}')
    const { data, useDecks } = await load()
    expect(data.accountOwner()).toBeNull()
    expect(useDecks.getState().decks).toEqual([])
    expect(ls.getItem('mf-decks')).toBeNull()
    expect(ls.getItem('mf-settings')).not.toBeNull() // settings stay
  })

  it('keeps the cache of a device that was signed in before and hands it to that account', async () => {
    ls.setItem('mf-auth-hint', '1')
    ls.setItem('mf-decks', persisted([deck('a')]))
    ls.setItem('mf-sync-u1', '{"a":1}')
    const { data, session, useDecks } = await load()
    expect(useDecks.getState().decks.map((d) => d.id)).toEqual(['a'])
    await session.enterAccount('u1')
    expect(data.accountOwner()).toBe('u1')
    expect(useDecks.getState().decks.map((d) => d.id)).toEqual(['a'])
    expect(ls.getItem('mf-sync-u1')).toBe('{"a":1}') // bookkeeping still matches the data
  })

  it('does not save while signed out, and takes tried-out decks into the account on sign-in', async () => {
    const { data, session, useDecks } = await load()
    useDecks.setState({ decks: [deck('try') as never] })
    expect(ls.getItem('mf-decks')).toBeNull()
    await session.enterAccount('u1')
    expect(data.accountOwner()).toBe('u1')
    expect(JSON.parse(ls.getItem('mf-decks')!).state.decks.map((d: { id: string }) => d.id)).toEqual(['try'])
  })

  it('drops the cache and sync bookkeeping of another account', async () => {
    ls.setItem('mf-account-owner', 'u1')
    ls.setItem('mf-auth-hint', '1')
    ls.setItem('mf-decks', persisted([deck('a')]))
    ls.setItem('mf-sync-u2', '{"old":1}')
    const { data, session, useDecks } = await load()
    await session.enterAccount('u2')
    expect(data.accountOwner()).toBe('u2')
    expect(useDecks.getState().decks).toEqual([])
    // stale bookkeeping would make sync delete u2's decks in the cloud
    expect(ls.getItem('mf-sync-u2')).toBeNull()
  })

  it('removes everything of the account on sign-out', async () => {
    ls.setItem('mf-account-owner', 'u1')
    ls.setItem('mf-decks', persisted([deck('a')]))
    ls.setItem('mf-sync-u1', '{"a":1}')
    const { data, session, useDecks } = await load()
    expect(useDecks.getState().decks).toHaveLength(1)
    await session.leaveAccount()
    expect(data.accountOwner()).toBeNull()
    expect(useDecks.getState().decks).toEqual([])
    expect(ls.getItem('mf-decks')).toBeNull()
    expect(ls.getItem('mf-sync-u1')).toBeNull()
    expect(ls.getItem('mf-account-owner')).toBeNull()
  })

  it('favourite prints need an account', async () => {
    const { usePrints } = await load()
    const { useUi } = await import('@/store/ui')
    const added = usePrints.getState().toggle({ id: 'p1', name: 'Sol Ring', qty: 1 } as never)
    expect(added).toBe(false)
    expect(usePrints.getState().favs).toEqual({})
    expect(useUi.getState().loginReason).toMatch(/Lieblingsdrucke/)
  })
})
