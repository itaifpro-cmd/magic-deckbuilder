/**
 * Command Zone ⇄ Forge gateway.
 *
 * Forge's web module (forge-gui-web) runs one table per Java process. This gateway starts one
 * Forge process per game, sits at that table as the human player's netplay seat, sets the table up
 * (Commander, the decks as decklists, AI opponents) and then relays Forge's game protocol between
 * the process and the app's browser over one WebSocket.
 *
 * Browser → gateway (first messages on wss://…/play):
 *   {t:'gw.auth', idToken}                               Firebase ID token (required when FIREBASE_PROJECT_ID is set)
 *   {t:'gw.create', seats:[{name, ai, deck, aiProfile?}], bracket?}   seat 0 is the human
 *   {t:'gw.resume', gameId}                              reattach after a reload or a dropped connection
 * Gateway → browser:
 *   {t:'gw.ready', uid}  {t:'gw.progress', label}  {t:'gw.created', gameId}  {t:'gw.error', message}  {t:'gw.closed', reason}
 *   and every game message from Forge as it is ({t:'state'}, {t:'prompt'}, {t:'request'} …).
 * After gw.created the browser's messages go to Forge, limited to the commands a player needs in a game.
 */
import { spawn } from 'node:child_process'
import { randomBytes, randomUUID } from 'node:crypto'
import { createServer } from 'node:http'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer as netServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { WebSocket, WebSocketServer } from 'ws'
import { createRemoteJWKSet, jwtVerify } from 'jose'

const env = process.env
const CONFIG = {
  port: Number(env.PORT ?? 8080),
  /** Folder that holds Forge's `res` folder; the process runs there so Forge finds it. */
  forgeHome: resolve(env.FORGE_HOME ?? '/opt/forge'),
  forgeJar: resolve(env.FORGE_JAR ?? join(env.FORGE_HOME ?? '/opt/forge', 'forge-gui-web.jar')),
  javaOpts: (env.JAVA_OPTS ?? '-Xmx1200m -XX:+UseSerialGC').split(/\s+/).filter(Boolean),
  maxGames: Number(env.MAX_GAMES ?? 8),
  maxGamesPerUser: Number(env.MAX_GAMES_PER_USER ?? 2),
  /** How long a game survives without a connected browser. */
  graceMs: Number(env.GRACE_MINUTES ?? 20) * 60_000,
  /** Games older than this are ended in any case. */
  maxGameMs: Number(env.MAX_GAME_HOURS ?? 6) * 3_600_000,
  firebaseProject: env.FIREBASE_PROJECT_ID ?? '',
  /** Forge's language for prompts and the log (card names stay English in OracleName). */
  language: env.FORGE_LANGUAGE ?? 'de-DE',
  allowedOrigins: (env.ALLOWED_ORIGINS ?? '').split(',').map((s) => s.trim()).filter(Boolean),
}

const log = (...a) => console.log(new Date().toISOString(), ...a)

// ------------------------------------------------------------------ auth

const jwks = CONFIG.firebaseProject
  ? createRemoteJWKSet(new URL('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'))
  : null

async function verifyToken(idToken) {
  if (!jwks) return 'dev'
  const { payload } = await jwtVerify(idToken, jwks, {
    issuer: `https://securetoken.google.com/${CONFIG.firebaseProject}`,
    audience: CONFIG.firebaseProject,
  })
  if (!payload.sub) throw new Error('token without user')
  return payload.sub
}

// ------------------------------------------------------------------ Forge processes

function freePort() {
  return new Promise((ok, fail) => {
    const s = netServer()
    s.unref()
    s.on('error', fail)
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address()
      s.close(() => ok(port))
    })
  })
}

/** Commands the browser may send to Forge during a game. Lobby, deck, dev-mode and hosting commands stay with the gateway. */
const GAME_COMMANDS = new Set([
  'ok', 'cancel', 'endTurn', 'stopYield', 'autoPass', 'concede', 'undo',
  'selectCard', 'selectPlayer', 'selectStackItem', 'detail', 'playerDetail', 'stackMenu',
  'reply', 'useMana', 'stackYield', 'autoYieldTop', 'autoDecision', 'toggleStop', 'toggleMarker',
  'drawOffer', 'nextGame', 'say',
  // manual changes and undo (Forge's developer tools, only for the player's own game)
  'dev', 'setStops',
])

const DEV_ACTIONS = new Set(['dumpGameState', 'setupGameState'])

/** Forge messages the app has no use for. */
const DROPPED = new Set(['sound', 'pictureReady', 'presence', 'formats', 'decks', 'chat', 'addresses', 'cardSets', 'netDecks'])

const games = new Map()

class Game {
  constructor(uid) {
    this.id = randomUUID()
    this.uid = uid
    this.clientId = randomBytes(12).toString('hex')
    this.created = Date.now()
    this.browser = null
    this.forge = null
    this.proc = null
    this.port = 0
    this.token = ''
    this.home = ''
    this.started = false
    this.gotState = false
    this.closed = false
    this.waiters = []
    this.graceTimer = null
    this.lastLobby = null
  }

  /** Start the Java process and wait until its web server listens. */
  async launch() {
    this.port = await freePort()
    this.home = mkdtempSync(join(tmpdir(), 'forge-'))
    // Forge's profile for this process: the app shows Scryfall images, so Forge must not download any
    const prefsDir = join(this.home, '.forge', 'preferences')
    mkdirSync(prefsDir, { recursive: true })
    writeFileSync(join(prefsDir, 'forge.preferences'), [
      'UI_ENABLE_ONLINE_IMAGE_FETCHER=false',
      `UI_LANGUAGE=${CONFIG.language}`,
      'UI_ENABLE_SOUNDS=false',
      'UI_ENABLE_MUSIC=false',
      'DEV_MODE_ENABLED=true',
    ].join('\n') + '\n')
    const args = [
      ...CONFIG.javaOpts,
      '-Djava.awt.headless=true',
      '-Dforge.web.noBrowser=true',
      '-Dforge.web.noConsole=true',
      // the gateway decides when a game is over; Forge would quit 15 s after its last socket closes
      '-Dforge.web.keepOpen=true',
      `-Dforge.web.port=${this.port}`,
      `-Duser.home=${this.home}`,
      '-jar', CONFIG.forgeJar,
    ]
    this.proc = spawn('java', args, { cwd: CONFIG.forgeHome, stdio: ['ignore', 'pipe', 'pipe'] })
    this.proc.on('exit', (code) => {
      log(`game ${this.id}: forge exited (${code})`)
      this.close('Forge wurde beendet.')
    })
    this.token = await new Promise((ok, fail) => {
      const timer = setTimeout(() => fail(new Error('Forge startet nicht.')), 120_000)
      let buf = ''
      const onData = (d) => {
        buf += d.toString()
        const m = buf.match(/\?token=([0-9a-f]+)/)
        if (m) {
          clearTimeout(timer)
          this.proc.stdout.off('data', onData)
          ok(m[1])
        }
        if (buf.length > 200_000) buf = buf.slice(-2000)
      }
      this.proc.stdout.on('data', onData)
      this.proc.stderr.on('data', onData)
      this.proc.on('exit', () => fail(new Error('Forge wurde beim Start beendet.')))
    })
    // keep draining the pipes so Forge never blocks on a full buffer
    // Forge's errors always reach the log (one line each; missing translations are noise)
    let pending = ''
    const errors = (d) => {
      const lines = (pending + d.toString()).split('\n')
      pending = lines.pop() ?? ''
      for (const l of lines) {
        if (/MissingResourceException|INVALID PROPERTY/.test(l)) continue
        if (/(Exception|Error)\b|^Caused by|SEVERE|\[ERROR/.test(l) && !/^\s+at /.test(l)) log(`game ${this.id}: forge: ${l.trim().slice(0, 400)}`)
      }
    }
    const sink = process.env.DEBUG_FORGE ? (d) => process.stdout.write(`[forge ${this.id.slice(0, 8)}] ${d}`) : errors
    this.proc.stdout.on('data', sink)
    this.proc.stderr.on('data', sink)
  }

  /** (Re)open the gateway's netplay seat. Forge sends the whole table to a seat that reconnects. */
  connectForge() {
    return new Promise((ok, fail) => {
      if (this.forge) {
        this.forge.removeAllListeners()
        this.forge.close()
      }
      const url = `ws://127.0.0.1:${this.port}/ws?client=${this.clientId}&token=${this.token}`
      const ws = new WebSocket(url, { headers: { Origin: `http://127.0.0.1:${this.port}` }, maxPayload: 1 << 24 })
      this.forge = ws
      ws.on('open', () => ok())
      ws.on('error', (e) => fail(e))
      ws.on('message', (data) => this.fromForge(data.toString()))
      ws.on('close', () => {
        if (this.forge === ws && !this.closed) log(`game ${this.id}: forge socket closed`)
      })
    })
  }

  fromForge(text) {
    let msg
    try {
      msg = JSON.parse(text)
    } catch {
      return
    }
    // lobby messages may carry only the parts of the table that changed
    if (msg.t === 'lobby' && msg.table) msg.table = this.lastLobby = { ...(this.lastLobby ?? {}), ...msg.table }
    if (process.env.DEBUG_FORGE && !this.started) console.log('forge>', msg.t === 'lobby' ? JSON.stringify({ keys: Object.keys(msg.table), seats: msg.table.seats, canStart: msg.table.canStart, problems: msg.table.problems }).slice(0, 1500) : text.slice(0, 200))
    for (const w of [...this.waiters]) {
      if (w.pred(msg)) {
        this.waiters.splice(this.waiters.indexOf(w), 1)
        clearTimeout(w.timer)
        w.ok(msg)
      }
    }
    if (msg.t === 'hostChoice') {
      // Forge asks the host before it starts with a deck that breaks the format's rules (too many cards,
      // a second copy …). Our table plays such decks, like the built-in engine; the player hears why.
      const ignore = (msg.options ?? []).findIndex((o) => /^(ignore|ignorieren)$/i.test(String(o)))
      log(`game ${this.id}: host choice "${msg.title ?? ''}": ${String(msg.message ?? '').replace(/\s+/g, ' ').slice(0, 300)} -> ${ignore >= 0 ? 'ignore' : 'decline'}`)
      this.send({ t: 'hostChoice', id: msg.id, value: ignore >= 0 ? [ignore] : [] })
      if (ignore >= 0 && msg.message) {
        const text = String(msg.message).replace(/^.*?:\s*/s, '').replace(/\s+/g, ' ').trim()
        this.toBrowser(JSON.stringify({ t: 'gw.warning', message: `Nicht regelkonform, wird trotzdem gespielt – ${text}` }))
      }
      return
    }
    if (!this.started || DROPPED.has(msg.t)) return
    if (!this.gotState) {
      // until the table shows, nobody can answer Forge: log what it says, take its default answers
      if (msg.t === 'state') this.gotState = true
      else {
        log(`game ${this.id}: before the first state: ${text.slice(0, 600)}`)
        if (msg.t === 'request' && msg.id != null) this.send({ t: 'reply', id: msg.id, value: msg.default ?? [] })
      }
    }
    if (msg.t === 'gameOver') this.over = true
    this.toBrowser(text)
  }

  waitFor(pred, ms = 30_000, what = 'Antwort') {
    return new Promise((ok, fail) => {
      const w = { pred, ok, timer: setTimeout(() => {
        this.waiters.splice(this.waiters.indexOf(w), 1)
        fail(new Error(`Forge: keine ${what} (Zeitüberschreitung).`))
      }, ms) }
      this.waiters.push(w)
    })
  }

  send(msg) {
    if (this.forge?.readyState === WebSocket.OPEN) this.forge.send(JSON.stringify(msg))
  }

  toBrowser(text) {
    if (this.browser?.readyState === WebSocket.OPEN) this.browser.send(text)
  }

  progress(label) {
    log(`game ${this.id}: ${label} (+${((Date.now() - this.created) / 1000).toFixed(1)} s)`)
    this.toBrowser(JSON.stringify({ t: 'gw.progress', label }))
  }

  /** Set up a Commander table: seat 0 is the human, the others are AI. */
  async setup(seats, bracket) {
    const hello = this.waitFor((m) => m.t === 'hello', 60_000, 'Begrüßung')
    await this.connectForge()
    await hello
    this.send({ t: 'setName', name: seats[0].name.slice(0, 24) || 'Spieler', avatar: 0 })
    this.send({ t: 'claimHost', password: '' })
    const lobby = (pred, what) => this.waitFor((m) => m.t === 'lobby' && m.table && pred(m.table), 30_000, what).then((m) => m.table)
    const opened = lobby(() => true, 'Tisch')
    this.send({ t: 'lobby' })
    let table = await opened
    if (table.format !== 'Commander') {
      const p = lobby((t) => t.format === 'Commander', 'Commander-Tisch')
      this.send({ t: 'setFormat', format: 'Commander' })
      table = await p
    }
    if (table.seats.length !== seats.length) {
      const p = lobby((t) => t.seats.length === seats.length, 'Spielerzahl')
      this.send({ t: 'setPlayerCount', count: seats.length })
      table = await p
    }
    if (table.gamesPerMatch !== 1) this.send({ t: 'setMatchLength', games: 1 })
    for (let i = 1; i < seats.length; i++) {
      if (table.seats[i].type !== 'AI') this.send({ t: 'aiSeat', index: i })
    }
    for (let i = 0; i < seats.length; i++) {
      this.progress(`Deck ${i + 1}/${seats.length} an Forge übergeben …`)
      const name = `cz-${this.id.slice(0, 8)}-${i}`
      const p = lobby((t) => t.seats[i]?.deckName === name || t.seats[i]?.deck?.endsWith(name), `Deck für Platz ${i + 1}`)
      this.send({ t: 'importCommit', text: seats[i].deck, name, format: 'Commander', unrestricted: false, action: 'use', seat: i, clash: 'replace' })
      table = await p
      if (i > 0 && seats[i].name) this.send({ t: 'setSeat', index: i, name: seats[i].name.slice(0, 24), ...(seats[i].aiProfile ? { aiProfile: seats[i].aiProfile } : {}) })
    }
    if (bracket) this.send({ t: 'setMaxBracket', bracket })
    table = await lobby((t) => t.canStart || t.problems.length > 0, 'Startfreigabe').catch(() => this.lastLobby)
    if (!table?.canStart) {
      // give Forge a moment: the last seat change may still be on its way
      table = await lobby((t) => t.canStart, 'Startfreigabe').catch(() => this.lastLobby)
    }
    if (!table?.canStart) throw new Error(`Forge kann nicht starten: ${(table?.problems ?? []).join('; ') || 'unbekannter Grund'}`)
    this.progress('Partie startet …')
    const firstState = this.waitFor((m) => m.t === 'state', 120_000, 'Partie')
    // Forge refuses some starts with a message instead of a table
    const refused = this.waitFor((m) => m.t === 'error' || (m.t === 'notice' && m.error), 120_000, 'Ablehnung').then(
      (m) => { throw new Error(`Forge: ${m.message ?? m.title ?? 'Start abgelehnt'}`) },
      () => new Promise(() => {}),
    )
    this.started = true
    this.send({ t: 'start', spectate: false })
    await Promise.race([firstState, refused])
  }

  attach(ws) {
    if (this.browser && this.browser !== ws) {
      try {
        this.browser.send(JSON.stringify({ t: 'gw.closed', reason: 'Die Partie wurde in einem anderen Fenster geöffnet.' }))
        this.browser.close()
      } catch {
        /* ignore */
      }
    }
    this.browser = ws
    clearTimeout(this.graceTimer)
  }

  detach(ws) {
    if (this.browser !== ws) return
    this.browser = null
    clearTimeout(this.graceTimer)
    this.graceTimer = setTimeout(() => this.close('Niemand mehr verbunden.'), this.over ? 60_000 : CONFIG.graceMs)
  }

  close(reason) {
    if (this.closed) return
    this.closed = true
    games.delete(this.id)
    clearTimeout(this.graceTimer)
    for (const w of this.waiters) {
      clearTimeout(w.timer)
    }
    this.waiters = []
    try {
      this.browser?.send(JSON.stringify({ t: 'gw.closed', reason }))
      this.browser?.close()
    } catch {
      /* ignore */
    }
    try {
      this.forge?.close()
    } catch {
      /* ignore */
    }
    // the profile folder goes once Forge has stopped writing to it
    const home = this.home
    const removeHome = () => {
      if (!home) return
      try {
        rmSync(home, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 })
      } catch (e) {
        log(`game ${this.id}: could not remove ${home}`, e instanceof Error ? e.message : e)
      }
    }
    if (this.proc && this.proc.exitCode === null) {
      this.proc.once('exit', removeHome)
      this.proc.kill('SIGTERM')
      setTimeout(() => this.proc.exitCode === null && this.proc.kill('SIGKILL'), 5000).unref()
    } else removeHome()
    log(`game ${this.id}: closed (${reason}) – ${games.size} running`)
  }
}

// ------------------------------------------------------------------ browser connections

function validSeats(seats) {
  if (!Array.isArray(seats) || seats.length < 2 || seats.length > 6) return 'Zwei bis sechs Plätze.'
  for (const s of seats) {
    if (typeof s?.deck !== 'string' || s.deck.length < 10 || s.deck.length > 20_000) return 'Ungültige Deckliste.'
    if (typeof s.name !== 'string') return 'Name fehlt.'
  }
  return null
}

function handleBrowser(ws) {
  let uid = null
  let game = null
  /** the token check under way, if any */
  let authing = null
  // keeps proxies and mobile networks from dropping a quiet connection
  const ping = setInterval(() => ws.readyState === WebSocket.OPEN && ws.ping(), 25_000)
  ws.on('close', () => clearInterval(ping))
  const fail = (message) => ws.send(JSON.stringify({ t: 'gw.error', message }))
  ws.on('message', async (data) => {
    let msg
    try {
      msg = JSON.parse(data.toString())
    } catch {
      return
    }
    if (msg.t === 'gw.auth') {
      authing = verifyToken(String(msg.idToken ?? '')).then(
        (u) => {
          uid = u
          ws.send(JSON.stringify({ t: 'gw.ready', uid }))
        },
        () => {
          fail('Anmeldung fehlgeschlagen.')
          ws.close()
        },
      )
      await authing
      return
    }
    // the app sends its next message (resume, create) right after the token: wait for the check
    if (!uid && authing) await authing
    if (!uid) {
      if (jwks) return fail('Bitte zuerst anmelden.')
      uid = 'dev'
    }
    if (msg.t === 'gw.create') {
      if (game) return fail('Diese Verbindung spielt bereits.')
      const problem = validSeats(msg.seats)
      if (problem) return fail(problem)
      const mine = [...games.values()].filter((g) => g.uid === uid).sort((a, b) => a.created - b.created)
      while (mine.length >= CONFIG.maxGamesPerUser) mine.shift().close('Eine neuere Partie wurde gestartet.')
      if (games.size >= CONFIG.maxGames) return fail('Der Forge-Server ist gerade voll. Bitte gleich nochmal versuchen.')
      game = new Game(uid)
      games.set(game.id, game)
      game.attach(ws)
      log(`game ${game.id}: starting for ${uid} (${msg.seats.length} seats) – ${games.size} running`)
      try {
        game.progress('Forge wird gestartet …')
        const t0 = Date.now()
        await game.launch()
        game.progress('Tisch wird eingerichtet …')
        await game.setup(msg.seats, Number(msg.bracket) || 0)
        ws.send(JSON.stringify({ t: 'gw.created', gameId: game.id }))
        log(`game ${game.id}: running after ${Date.now() - t0} ms`)
      } catch (e) {
        log(`game ${game?.id}: setup failed`, e)
        fail(e instanceof Error ? e.message : 'Die Partie konnte nicht gestartet werden.')
        game?.close('Start fehlgeschlagen.')
        game = null
      }
      return
    }
    if (msg.t === 'gw.resume') {
      const g = games.get(String(msg.gameId))
      if (!g || g.uid !== uid) return fail('Diese Forge-Partie läuft nicht mehr.')
      game = g
      g.attach(ws)
      ws.send(JSON.stringify({ t: 'gw.created', gameId: g.id }))
      await g.connectForge().catch(() => fail('Verbindung zu Forge fehlgeschlagen.'))
      return
    }
    if (msg.t === 'gw.end') {
      game?.close('Partie beendet.')
      game = null
      return
    }
    // of Forge's developer tools only reading and setting the game state, as text (no files, no other cheats)
    if (msg.t === 'dev' && !(DEV_ACTIONS.has(msg.action) && (msg.text === undefined || typeof msg.text === 'string'))) return
    if (game?.started && GAME_COMMANDS.has(msg.t)) game.send(msg)
  })
  ws.on('close', () => game?.detach(ws))
  ws.on('error', () => game?.detach(ws))
}

// ------------------------------------------------------------------ HTTP

const server = createServer((req, res) => {
  if (req.url === '/health') {
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ ok: true, games: games.size, maxGames: CONFIG.maxGames }))
    return
  }
  res.writeHead(404)
  res.end()
})

const wss = new WebSocketServer({ noServer: true, maxPayload: 1 << 20 })
server.on('upgrade', (req, socket, head) => {
  const url = new URL(req.url ?? '/', 'http://x')
  const origin = req.headers.origin ?? ''
  if (url.pathname !== '/play' || (CONFIG.allowedOrigins.length && !CONFIG.allowedOrigins.includes(origin))) {
    socket.destroy()
    return
  }
  wss.handleUpgrade(req, socket, head, (ws) => handleBrowser(ws))
})

setInterval(() => {
  for (const g of games.values()) if (Date.now() - g.created > CONFIG.maxGameMs) g.close('Zeitlimit erreicht.')
}, 60_000).unref()

const shutdown = () => {
  for (const g of [...games.values()]) g.close('Server wird neu gestartet.')
  setTimeout(() => process.exit(0), 500)
}
process.on('uncaughtException', (e) => log('uncaught exception (server keeps running)', e))
process.on('unhandledRejection', (e) => log('unhandled rejection (server keeps running)', e))
process.on('SIGTERM', shutdown)
process.on('SIGINT', shutdown)

server.listen(CONFIG.port, () => log(`gateway on :${CONFIG.port}, forge ${CONFIG.forgeJar}, auth ${jwks ? 'firebase' : 'off (dev)'}`))
