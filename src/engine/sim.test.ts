/**
 * AI-vs-AI simulations.
 *  - offline: 4 AI players with fixture decks (always runs)
 *  - network (NETWORK=1): EDHREC average decks, real Scryfall data + Forge scripts
 */
import { beforeAll, describe, expect, it } from 'vitest'
import type { CardDef, GameSetup, GameState, Personality } from './types'
import { createGame, loadDefinitions, step } from './index'
import { ALL_DEFS, deck } from './testkit'
import { internal } from './util'
import { hasForgeScript } from './scripts'

export function simulate(s0: GameState, opts: { maxRounds?: number; maxSteps?: number } = {}) {
  let s = s0
  const maxRounds = opts.maxRounds ?? 40
  const maxSteps = opts.maxSteps ?? 20000
  let steps = 0
  let slowest = 0
  let totalMs = 0
  const players = s.players.length
  while (!s.finished && steps < maxSteps && s.turn <= maxRounds * players) {
    const t0 = performance.now()
    const r = step(s)
    const dt = performance.now() - t0
    totalMs += dt
    slowest = Math.max(slowest, dt)
    steps++
    if (!r.changed) {
      // no human in these games: a non-change means a stall
      throw new Error(`stalled at turn ${r.state.turn} step ${r.state.step} pending=${r.state.pending?.kind} prio=${r.state.priorityPlayerId}`)
    }
    s = r.state
  }
  return { state: s, steps, avgMs: totalMs / Math.max(1, steps), slowest }
}

const PERS: Personality[] = ['aggro', 'control', 'midrange', 'chaos']

describe('offline AI simulation', () => {
  const fixtureDeck = (main: string): { name: string; qty: number }[] =>
    deck({
      [main]: 37,
      'Grizzly Bears': 4,
      'Colossal Dreadmaw': 3,
      'Serra Angel': 3,
      'Typhoid Rats': 3,
      'Silver Knight': 3,
      'Vampire Nighthawk': 3,
      'Llanowar Elves': 3,
      'Sol Ring': 1,
      'Simic Signet': 2,
      'Elvish Visionary': 3,
      'Goblin Instigator': 3,
      'Lightning Bolt': 3,
      Counterspell: 2,
      'Wrath of God': 1,
      Divination: 2,
      'Giant Growth': 2,
      'Rampant Growth': 3,
      Opt: 2,
      'Swords to Plowshares': 2,
      'Fire Charm': 2,
      Pacifism: 2,
      Bonesplitter: 2,
      'Glorious Anthem': 1,
      'Test Walker': 1,
      'Mind Rot': 1,
      'Prosperity Elf': 2,
    })
  for (const seed of [1, 2, 3]) {
    it(`4 AI players, seed ${seed}`, () => {
      const setup: GameSetup = {
        seed,
        players: ['Forest', 'Mountain', 'Plains', 'Island'].map((land, i) => ({
          id: `ai${i}`,
          name: `KI ${i + 1}`,
          isHuman: false,
          ai: { personality: PERS[i], difficulty: (['easy', 'normal', 'hard', 'normal'] as const)[i] },
          color: '#888',
          deck: { name: land, commanders: [i % 2 ? 'Ember Commander' : 'Kraul Commander'], cards: fixtureDeck(land) },
        })),
      }
      const s = createGame(setup, ALL_DEFS)
      const r = simulate(s, { maxRounds: 40 })
      const winner = r.state.players.find((p) => p.id === r.state.winnerId)?.name ?? '—'
      console.log(`[offline seed ${seed}] turns=${r.state.turn} steps=${r.steps} winner=${winner} avg=${r.avgMs.toFixed(2)}ms max=${r.slowest.toFixed(1)}ms unsupported=${JSON.stringify(internal(r.state).unsupported)}`)
      expect(r.state.turn).toBeGreaterThan(4)
    })
  }
})

const NET = process.env.NETWORK === '1'

describe.skipIf(!NET)('network AI simulation (EDHREC average decks)', () => {
  const COMMANDERS = ["Atraxa, Praetors' Voice", 'Krenko, Mob Boss', 'Edgar Markov', 'Kinnan, Bonder Prodigy']
  let defs: Record<string, CardDef> = {}
  const decks: { commander: string; cards: { name: string; qty: number }[] }[] = []

  beforeAll(() => {
    // Node's fetch sends a library default User-Agent which the Scryfall API rejects (browsers are fine).
    const orig = globalThis.fetch
    globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
      const headers = new Headers(init?.headers)
      if (!headers.has('User-Agent')) headers.set('User-Agent', 'ManaforgeEngineTest/0.1')
      if (!headers.has('Accept')) headers.set('Accept', 'application/json;q=0.9,*/*;q=0.8')
      return orig(input, { ...init, headers })
    }) as typeof fetch
  })

  it('loads decks and definitions', async () => {
    const { getAverageDeck } = await import('@/lib/edhrec')
    for (const c of COMMANDERS) {
      const d = await getAverageDeck(c)
      const cards = Object.values(d.cards).flat().map(([name, qty]) => ({ name, qty }))
      decks.push({ commander: d.commanders[0] ?? c, cards })
    }
    const names = decks.flatMap((d) => [d.commander, ...d.cards.map((c) => c.name)])
    const t0 = Date.now()
    const res = await loadDefinitions(names, () => undefined)
    defs = res.defs
    const real = Object.values(defs).filter((d) => !d.key.startsWith('token:'))
    const withScript = real.filter((d) => hasForgeScript(d)).length
    console.log(`[network] ${real.length} cards loaded in ${((Date.now() - t0) / 1000).toFixed(1)}s, Forge scripts: ${withScript}/${real.length} (${((withScript / real.length) * 100).toFixed(1)}%), tokens: ${Object.keys(defs).length - real.length}, missing: ${res.missing.join(', ') || '—'}`)
    expect(real.length).toBeGreaterThan(200)
  }, 600_000)

  for (const seed of [11, 12, 13]) {
    it(`4-player AI game seed ${seed}`, () => {
      expect(decks.length).toBe(4)
      const setup: GameSetup = {
        seed,
        players: decks.map((d, i) => ({
          id: `ai${i}`,
          name: d.commander.split(',')[0],
          isHuman: false,
          ai: { personality: PERS[i], difficulty: 'normal' },
          color: '#888',
          deck: { name: d.commander, commanders: [d.commander], cards: d.cards },
        })),
      }
      const s = createGame(setup, defs)
      const r = simulate(s, { maxRounds: 40, maxSteps: 20000 })
      const st = r.state
      const winner = st.players.find((p) => p.id === st.winnerId)?.name ?? '— (cap)'
      const unsupported = Object.entries(internal(st).unsupported).sort((a, b) => b[1] - a[1]).slice(0, 25)
      console.log(`[network seed ${seed}] turns=${st.turn} rounds=${Math.ceil(st.turn / 4)} steps=${r.steps} winner=${winner} avgStep=${r.avgMs.toFixed(2)}ms maxStep=${r.slowest.toFixed(1)}ms`)
      console.log(`  life: ${st.players.map((p) => `${p.name}=${p.life}${p.eliminated ? `(out: ${p.eliminatedReason})` : ''}`).join(', ')}`)
      console.log(`  stats: ${st.players.map((p) => `${p.name}: cast ${st.stats[p.id].spellsCast}, dmg ${st.stats[p.id].damageDealt}`).join(' | ')}`)
      console.log(`  unsupported: ${unsupported.map(([k, v]) => `${k}×${v}`).join(', ')}`)
      expect(st.turn).toBeGreaterThan(4)
    }, 300_000)
  }
})
