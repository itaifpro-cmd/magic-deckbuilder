/**
 * Smoke test: start a 4-player Commander game through the gateway and let the human seat
 * answer everything with Forge's defaults until a few turns have passed.
 *   GATEWAY=ws://127.0.0.1:8080/play node scripts/smoke.mjs
 */
import { WebSocket } from 'ws'
import { appendFileSync } from 'node:fs'

const url = process.env.GATEWAY ?? 'ws://127.0.0.1:8080/play'
const TURNS = Number(process.env.TURNS ?? 4)
const deck = (cmd, lands) => `Commander\n1 ${cmd}\nDeck\n${lands.map(([n, q]) => `${q} ${n}`).join('\n')}\n`
const seats = [
  { name: 'Tester', ai: false, deck: deck('Rin and Seri, Inseparable', [['Mountain', 30], ['Forest', 30], ['Plains', 29], ['Grizzly Bears', 1], ['Llanowar Elves', 1], ['Lightning Bolt', 1], ['Swords to Plowshares', 1], ['Wild Nacatl', 1], ['Savannah Lions', 1], ['Elvish Mystic', 1], ['Shock', 1], ['Giant Growth', 1], ['Raging Goblin', 1]]) },
  { name: 'KI 1', ai: true, deck: deck('Krenko, Mob Boss', [['Mountain', 95], ['Goblin Guide', 1], ['Shock', 1], ['Lightning Bolt', 1], ['Raging Goblin', 1]]) },
  { name: 'KI 2', ai: true, deck: deck('Choco, Seeker of Paradise', [['Forest', 33], ['Island', 33], ['Plains', 33]]) },
  { name: 'KI 3', ai: true, deck: deck('Edgar Markov', [['Swamp', 40], ['Mountain', 30], ['Plains', 29]]) },
]
const ws = new WebSocket(url)
const t0 = Date.now()
const counts = {}
let turn = 0
let bytes = 0
const objs = new Map()
ws.on('open', () => ws.send(JSON.stringify({ t: 'gw.create', seats })))
ws.on('message', (d) => {
  const s = d.toString()
  if (process.env.DUMP) appendFileSync(process.env.DUMP, s + '\n')
  bytes += s.length
  const m = JSON.parse(s)
  counts[m.t] = (counts[m.t] ?? 0) + 1
  if (process.env.VERBOSE && !m.t.startsWith('gw.')) console.log('  ', s.slice(0, 260))
  if (m.t.startsWith('gw.')) console.log(((Date.now() - t0) / 1000).toFixed(1) + 's', s.slice(0, 300))
  if (m.t === 'gw.error' || m.t === 'gw.closed') process.exit(1)
  if (m.t === 'state') {
    for (const [k, v] of Object.entries(m.newObjects ?? {})) objs.set(k, { ...v })
    for (const [k, v] of Object.entries(m.deltas ?? {})) objs.set(k, { ...(objs.get(k) ?? {}), ...v })
    const game = objs.get(String(m.root))
    if (game?.Turn && game.Turn !== turn) {
      turn = game.Turn
      const players = (game.Players ?? []).map((r) => objs.get(String(r.ref)))
      console.log(((Date.now() - t0) / 1000).toFixed(1) + 's', `turn ${turn}`, players.map((p) => `${p?.Name}:${p?.Life} bf=${(p?.Battlefield ?? []).length}`).join(' | '))
      if (turn > TURNS) {
        console.log('done', JSON.stringify(counts), Math.round(bytes / 1024) + ' KB')
        ws.send(JSON.stringify({ t: 'gw.end' }))
        setTimeout(() => process.exit(0), 300)
      }
    }
  }
  if (m.t === 'prompt' && !m.ok?.enabled && m.selectablePlayers?.length) setTimeout(() => ws.send(JSON.stringify({ t: 'selectPlayer', key: m.selectablePlayers[0].ref })), 20)
  else if (m.t === 'prompt' && !m.ok?.enabled && m.selectableMin > 0 && m.selectable?.length) setTimeout(() => ws.send(JSON.stringify({ t: 'selectCard', key: m.selectable[0].ref, menu: false, x: 0, y: 0 })), 20)
  else if (m.t === 'prompt' && m.ok?.enabled) setTimeout(() => ws.send(JSON.stringify({ t: 'ok' })), 20)
  else if (m.t === 'prompt' && m.cancel?.enabled) setTimeout(() => ws.send(JSON.stringify({ t: 'cancel' })), 20)
  if (m.t === 'request') setTimeout(() => ws.send(JSON.stringify({ t: 'reply', id: m.id, value: m.default ?? null })), 20)
})
setTimeout(() => { console.log('timeout', JSON.stringify(counts)); process.exit(2) }, 300_000)
