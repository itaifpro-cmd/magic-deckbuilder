// Starts one 4-player Forge game against a gateway (auth off) and prints how long each step takes.
// Usage: node smoke.mjs ws://127.0.0.1:8080/play
import { WebSocket } from 'ws'
const url = process.argv[2] ?? 'ws://127.0.0.1:8080/play'
const deck = (cmd) => `Commander\n1 ${cmd}\nDeck\n40 Forest\n30 Plains\n29 Mountain\n`
const t0 = Date.now()
const at = () => `${((Date.now() - t0) / 1000).toFixed(1)}s`
const ws = new WebSocket(url, { headers: { Origin: 'https://commandzone.web.app' } })
let states = 0
ws.on('open', () => {
  console.log(at(), 'connected')
  ws.send(JSON.stringify({ t: 'gw.auth', idToken: '' }))
  ws.send(JSON.stringify({
    t: 'gw.create',
    seats: [
      { name: 'Tester', ai: false, deck: deck('Rin and Seri, Inseparable') },
      { name: 'KI 1', ai: true, deck: deck('Rin and Seri, Inseparable') },
      { name: 'KI 2', ai: true, deck: deck('Rin and Seri, Inseparable') },
      { name: 'KI 3', ai: true, deck: deck('Rin and Seri, Inseparable') },
    ],
  }))
})
ws.on('message', (d) => {
  const m = JSON.parse(String(d))
  if (m.t === 'state') { if (++states === 1) console.log(at(), 'first state'); return }
  if (m.t.startsWith('gw.') || m.t === 'prompt') console.log(at(), m.t, JSON.stringify(m).slice(0, 160))
  if (m.t === 'prompt' && m.opening) { console.log(at(), 'mulligan prompt – OK'); setTimeout(() => process.exit(0), 3000) }
  if (m.t === 'gw.error' || m.t === 'gw.closed') process.exit(1)
})
ws.on('close', (c) => { console.log(at(), 'socket closed', c); process.exit(1) })
ws.on('error', (e) => console.log(at(), 'socket error', e.message))
setTimeout(() => { console.log(at(), 'timeout'); process.exit(1) }, 300_000)
