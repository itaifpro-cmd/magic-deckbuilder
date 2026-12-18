import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ForgeSession } from './session'

type Receiver = { receive: (m: unknown) => void }
const state = (full: boolean, objs: Record<string, Record<string, unknown>>) => ({ t: 'state', full, seq: 1, root: 1, newObjects: objs, deltas: {}, visible: [], localPlayers: [2], events: [] })

describe('ForgeSession: rebuilt board', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('counts a resent full state as a rebuild until Forge is quiet for a moment', () => {
    const s = new ForgeSession()
    const r = s as unknown as Receiver
    r.receive(state(true, { 1: { Turn: 3 }, 2: { Name: 'Du' } }))
    // the first picture of a game is no rebuild
    expect(s.rebuilding).toBe(false)
    // a reconnect sends everything again, and the rest follows in further packets
    r.receive(state(true, { 1: { Turn: 3 } }))
    expect(s.rebuilding).toBe(true)
    vi.advanceTimersByTime(300)
    r.receive(state(false, { 2: { Name: 'Du' } }))
    vi.advanceTimersByTime(300)
    expect(s.rebuilding).toBe(true)
    vi.advanceTimersByTime(300)
    expect(s.rebuilding).toBe(false)
  })

  it('treats a restored game state (undo) as a rebuild', () => {
    const s = new ForgeSession()
    s.restoreState('')
    expect(s.rebuilding).toBe(true)
    vi.advanceTimersByTime(600)
    expect(s.rebuilding).toBe(false)
  })
})
