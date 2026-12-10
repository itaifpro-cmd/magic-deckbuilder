import { it } from 'vitest'
import fs from 'node:fs'
import type { CardDef, GameSetup, GameState, Personality } from './types'
import { createGame, loadDefinitions, step } from './index'
import { internal } from './util'
import { unit } from './turn'
import { produce } from 'immer'

const CACHE = '/tmp/claude-0/s/643801427349/scratchpad/netdefs.json'
const PERS: Personality[] = ['aggro', 'control', 'midrange', 'chaos']

async function load() {
  if (fs.existsSync(CACHE)) return JSON.parse(fs.readFileSync(CACHE, 'utf8'))
  const orig = globalThis.fetch
  globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
    const headers = new Headers(init?.headers)
    headers.set('User-Agent', 'ManaforgeEngineTest/0.1')
    headers.set('Accept', 'application/json;q=0.9,*/*;q=0.8')
    return orig(input, { ...init, headers })
  }) as typeof fetch
  const COMMANDERS = ["Atraxa, Praetors' Voice", 'Krenko, Mob Boss', 'Edgar Markov', 'Kinnan, Bonder Prodigy']
  const { getAverageDeck } = await import('@/lib/edhrec')
  const decks: { commander: string; cards: { name: string; qty: number }[] }[] = []
  for (const c of COMMANDERS) {
    const d = await getAverageDeck(c)
    decks.push({ commander: d.commanders[0] ?? c, cards: Object.values(d.cards).flat().map(([name, qty]) => ({ name, qty })) })
  }
  const res = await loadDefinitions(decks.flatMap((d) => [d.commander, ...d.cards.map((c) => c.name)]), () => undefined)
  const out = { decks, defs: res.defs }
  fs.writeFileSync(CACHE, JSON.stringify(out))
  return out
}

it('net debug', async () => {
  const { decks, defs } = (await load()) as { decks: { commander: string; cards: { name: string; qty: number }[] }[]; defs: Record<string, CardDef> }
  const seeds = (process.env.SEEDS ?? '11').split(',').map(Number)
  for (const seed of seeds) {
    const setup: GameSetup = {
      seed,
      players: decks.map((d, i) => ({ id: `ai${i}`, name: d.commander.split(',')[0], isHuman: false, ai: { personality: PERS[i], difficulty: 'normal' }, color: '#888', deck: { name: d.commander, commanders: [d.commander], cards: d.cards } })),
    }
    let s: GameState = createGame(setup, defs)
    const slow: [number, string][] = []
    let n = 0
    const t00 = performance.now()
    while (!s.finished && n < 30000 && s.turn <= 160) {
      const prevLog = s.log.length
      const t0 = performance.now()
      let u: ReturnType<typeof unit> | undefined
      const base = s
      s = produce(s, (d) => { d.events = []; u = unit(d, base) })
      const dt = performance.now() - t0
      n++
      if (dt > 30) slow.push([dt, `t${s.turn} ${s.step} prio=${s.priorityPlayerId} stack=${s.stack.length} bf=${s.battlefield.length} | ${s.log.slice(prevLog).map((l) => l.text).join(' / ').slice(0, 300)}`])
      if (!u!.changed && !s.finished) { console.log('stall', s.step, s.pending?.kind); break }
    }
    void step
    slow.sort((a, b) => b[0] - a[0])
    console.log(`seed ${seed}: units ${n} total ${(performance.now() - t00).toFixed(0)}ms turn ${s.turn} finished=${s.finished} winner=${s.winnerId}`)
    console.log(slow.slice(0, 12).map(([d, t]) => `${d.toFixed(1)} ${t}`).join('\n'))
    console.log('unsupported', JSON.stringify(internal(s).unsupported))
    if (process.env.LOGDUMP) fs.writeFileSync(`/tmp/claude-0/s/643801427349/scratchpad/log${seed}.txt`, s.log.map((l) => `[${l.turn}] ${l.text}`).join('\n'))
  }
}, 600_000)
