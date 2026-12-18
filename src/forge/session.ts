/**
 * One Forge game, seen from the browser: the WebSocket to our gateway, a mirror of Forge's tracked
 * objects and the open prompt / requests. Survives route changes (the start screen creates it, the
 * game page picks it up), so it lives in a module-level registry.
 */
import type { ClientMsg, FEvent, FPrompt, FProps, FRequest, ServerMsg } from './protocol'
import { forgeUrl } from './config'
import { withScriptedTokens } from './dump'

export type SessionStatus = 'connecting' | 'starting' | 'running' | 'reconnecting' | 'over' | 'closed' | 'error'

export interface LogLine {
  id: number
  turn: number
  type: string
  text: string
}

type Listener = () => void

/** attempts with growing pauses (1 s … 15 s), about 2 minutes in all */
const MAX_RETRIES = 12
/** how long an answered prompt stays answered when Forge does not send a new one */
const ANSWER_WAIT_MS = 3000
/** a rebuilt board counts as complete after this long without a board packet … */
const REBUILD_QUIET_MS = 450
/** … and at the latest after this long */
const REBUILD_MAX_MS = 10_000

export class ForgeSession {
  status: SessionStatus = 'connecting'
  progress = ''
  error: string | null = null
  /** gateway game id */
  gameId: string | null = null

  readonly objs = new Map<number, FProps>()
  root = 0
  /** Forge player key of the human seat */
  me: number | null = null
  visible = new Set<number>()
  prompt: FPrompt | null = null
  readonly requests = new Map<number, FRequest>()
  playable: number[] = []
  /** set by a rebuilt board until Forge sends a new prompt */
  playableStale = false
  log: LogLine[] = []
  /** events of the latest state packets, until the UI took them */
  events: FEvent[] = []
  eventTick = 0
  gameOver: { winners: number[] } | null = null
  notice: { title?: string; message?: string; error: boolean } | null = null
  /** information Forge only shows (reveals without cards) – shown as a toast, answered at once */
  infos: string[] = []
  /** bumps on every change; the UI rebuilds its view when it changes */
  version = 0
  /**
   * The prompt we already answered with OK, Cancel or End Turn. Forge's next prompt can take a moment
   * (triggers, the AI): until it comes, a second OK would land on it – e.g. on the attack prompt,
   * declaring no attackers. So an answered prompt counts as gone until Forge sends a new one.
   */
  private answered: { prompt: FPrompt; at: number } | null = null
  /**
   * Forge rebuilds the whole board after a restored game state (undo, manual changes) and resends it after a
   * reconnect – in several packets, with new objects. Until it has settled, the board shows the last
   * complete state and nothing counts as a game event.
   */
  private rebuildSince = 0
  private lastStateAt = 0
  private rebuildTimer: ReturnType<typeof setTimeout> | undefined
  private answeredTimer: ReturnType<typeof setTimeout> | undefined

  private ws: WebSocket | null = null
  private listeners = new Set<Listener>()
  private pending = false
  private logId = 0
  private waiters: { test: (m: ServerMsg) => boolean; resolve: (m: ServerMsg) => void; reject: (e: Error) => void }[] = []
  private intentionalClose = false
  /** fresh sign-in token for reconnects (Firebase tokens expire after an hour) */
  tokenSource: (() => Promise<string | null>) | null = null
  private retryTimer: ReturnType<typeof setTimeout> | undefined
  private retries = 0

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }

  /** Coalesces bursts of messages into one UI update. */
  private changed() {
    this.version++
    if (this.pending) return
    this.pending = true
    queueMicrotask(() => {
      this.pending = false
      for (const l of this.listeners) l()
    })
  }

  connect(idToken: string | null): Promise<void> {
    const url = forgeUrl()
    if (!url) return Promise.reject(new Error('Kein Forge-Server eingerichtet.'))
    this.intentionalClose = false
    if (this.status !== 'reconnecting') this.status = this.gameId ? 'connecting' : 'starting'
    this.changed()
    return new Promise((resolve, reject) => {
      let ws: WebSocket
      try {
        ws = new WebSocket(url)
      } catch (e) {
        reject(e instanceof Error ? e : new Error(String(e)))
        return
      }
      this.ws = ws
      ws.onopen = () => {
        if (idToken) this.send({ t: 'gw.auth', idToken })
        resolve()
      }
      ws.onerror = () => {
        if (this.status === 'connecting' || this.status === 'starting' || this.status === 'reconnecting') reject(new Error('Der Forge-Server ist nicht erreichbar.'))
      }
      ws.onclose = () => {
        if (this.ws !== ws) return
        this.ws = null
        const err = new Error(this.error ?? 'Verbindung zum Forge-Server getrennt.')
        for (const w of this.waiters.splice(0)) w.reject(err)
        if (!this.intentionalClose && this.status !== 'over' && this.status !== 'closed') {
          // a running game survives a dropped connection on the server (hosts cut long connections,
          // phones switch networks): reattach on our own
          if (this.gameId && (this.status === 'running' || this.status === 'reconnecting') && this.retries < MAX_RETRIES) {
            this.scheduleReconnect()
          } else {
            this.status = 'error'
            this.error ??= 'Verbindung zum Forge-Server getrennt.'
          }
        }
        this.changed()
      }
      ws.onmessage = (ev) => {
        let msg: ServerMsg
        try {
          msg = JSON.parse(String(ev.data))
        } catch {
          return
        }
        this.receive(msg)
      }
    })
  }

  private scheduleReconnect() {
    this.status = 'reconnecting'
    const delay = Math.min(1000 * 2 ** this.retries, 15_000)
    this.retries++
    clearTimeout(this.retryTimer)
    this.retryTimer = setTimeout(() => void this.reconnect(), delay)
  }

  private async reconnect() {
    if (this.intentionalClose || this.status !== 'reconnecting' || !this.gameId) return
    try {
      const token = this.tokenSource ? await this.tokenSource() : null
      await this.connect(token)
      this.status = 'reconnecting'
      this.send({ t: 'gw.resume', gameId: this.gameId })
    } catch {
      // onclose of the failed socket schedules the next try; a socket that never opened may not close
      if (!this.ws && this.status === 'reconnecting') {
        if (this.retries < MAX_RETRIES) this.scheduleReconnect()
        else {
          this.status = 'error'
          this.error = 'Verbindung zum Forge-Server getrennt.'
        }
        this.changed()
      }
    }
  }

  get connected() {
    return this.ws?.readyState === WebSocket.OPEN
  }

  send(msg: ClientMsg) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg))
  }

  /** Resolves with the first message that passes the test (and every message is still handled normally). */
  waitFor(test: (m: ServerMsg) => boolean, ms = 120_000): Promise<ServerMsg> {
    return new Promise((resolve, reject) => {
      const w = { test, resolve, reject }
      const timer = setTimeout(() => {
        this.waiters = this.waiters.filter((x) => x !== w)
        reject(new Error('Der Forge-Server antwortet nicht.'))
      }, ms)
      w.resolve = (m) => {
        clearTimeout(timer)
        resolve(m)
      }
      w.reject = (e) => {
        clearTimeout(timer)
        reject(e)
      }
      this.waiters.push(w)
    })
  }

  close(endGame: boolean) {
    this.intentionalClose = true
    clearTimeout(this.retryTimer)
    if (endGame) this.send({ t: 'gw.end' })
    this.ws?.close()
    this.ws = null
    if (this.status !== 'over') this.status = 'closed'
    this.changed()
  }

  // ---------------------------------------------------------------- commands

  /** Forge's whole game as text (its developer tools); manual changes and undo edit it. */
  async dumpState(): Promise<string> {
    const answer = this.waitFor((m) => m.t === 'devDump' || (m.t === 'notice' && !!m.title), 15_000)
    this.send({ t: 'dev', action: 'dumpGameState' })
    const m = await answer
    const r = m as unknown as { t: string; text?: string; message?: string; title?: string }
    if (r.t !== 'devDump') throw new Error(String(r.message ?? r.title ?? 'Forge gibt den Spielstand nicht heraus.'))
    return String(r.text ?? '')
  }

  /** Whether Forge is rebuilding the board right now (see rebuildSince). */
  get rebuilding(): boolean {
    if (!this.rebuildSince) return false
    const now = Date.now()
    // settled: no board packet for a moment (and never longer than REBUILD_MAX_MS)
    if (now - this.rebuildSince > REBUILD_MAX_MS || (now - this.lastStateAt > REBUILD_QUIET_MS && now - this.rebuildSince > REBUILD_QUIET_MS)) {
      this.rebuildSince = 0
      return false
    }
    return true
  }

  private startRebuild() {
    this.rebuildSince = Date.now()
    this.lastStateAt = Date.now()
    this.scheduleRebuildCheck()
  }

  /** tell the UI once the rebuild has settled, even if no further message comes */
  private scheduleRebuildCheck() {
    clearTimeout(this.rebuildTimer)
    this.rebuildTimer = setTimeout(() => {
      if (this.rebuilding) this.scheduleRebuildCheck()
      else this.changed()
    }, REBUILD_QUIET_MS + 30)
  }

  /** Rebuilds the board from such a text. */
  restoreState(text: string) {
    this.startRebuild()
    // Forge names playable cards only when it asks again: until then the list is out of date
    this.playableStale = true
    // Forge's own token descriptions lose every ability but keywords: rebuild tokens from their scripts
    this.send({ t: 'dev', action: 'setupGameState', text: withScriptedTokens(text) })
  }

  /** Whether the open prompt was answered already and Forge has not sent the next one yet. */
  get waiting(): boolean {
    const a = this.answered
    return !!a && a.prompt === this.prompt && Date.now() - a.at < ANSWER_WAIT_MS
  }

  private answer(msg: ClientMsg) {
    // a prompt answered already: drop the second click (it would answer Forge's next question)
    if (this.waiting) return
    if (this.prompt) {
      this.answered = { prompt: this.prompt, at: Date.now() }
      clearTimeout(this.answeredTimer)
      // Forge may keep the prompt (a refused answer): offer it again after a while
      this.answeredTimer = setTimeout(() => this.changed(), ANSWER_WAIT_MS + 50)
    }
    this.send(msg)
    this.changed()
  }

  ok = () => this.answer({ t: 'ok' })
  cancel = () => this.answer({ t: 'cancel' })
  endTurn = () => this.answer({ t: 'endTurn' })
  concede = () => this.send({ t: 'concede' })
  selectCard = (key: number) => this.send({ t: 'selectCard', key, menu: false, x: 0, y: 0 })
  selectPlayer = (key: number) => this.send({ t: 'selectPlayer', key })
  selectStackItem = (key: number) => this.send({ t: 'selectStackItem', key })
  reply = (id: number, value: unknown) => {
    this.requests.delete(id)
    this.send({ t: 'reply', id, value })
    this.changed()
  }

  /** The request shown to the player: the oldest open one. */
  get request(): FRequest | null {
    let oldest: FRequest | null = null
    for (const r of this.requests.values()) if (!oldest || r.id < oldest.id) oldest = r
    return oldest
  }

  // ---------------------------------------------------------------- incoming

  private receive(msg: ServerMsg) {
    for (const w of [...this.waiters]) {
      if (w.test(msg)) {
        this.waiters = this.waiters.filter((x) => x !== w)
        w.resolve(msg)
      }
    }
    switch (msg.t) {
      case 'gw.progress':
        this.progress = String(msg.label ?? '')
        break
      case 'gw.created':
        this.gameId = String(msg.gameId)
        if (this.status !== 'over') this.status = 'running'
        this.error = null
        this.retries = 0
        break
      case 'gw.error':
        this.error = String(msg.message ?? 'Fehler')
        if (this.status !== 'running') {
          this.status = 'error'
          this.intentionalClose = true
        }
        for (const w of this.waiters.splice(0)) w.reject(new Error(this.error))
        break
      case 'gw.warning':
        this.infos.push(String(msg.message ?? ''))
        break
      case 'gw.closed':
        this.intentionalClose = true
        if (this.status !== 'over') {
          this.status = 'closed'
          this.error = String(msg.reason ?? 'Die Partie wurde beendet.')
        }
        break
      case 'hello':
        // Forge replays open requests after every hello
        this.requests.clear()
        break
      case 'state':
        this.applyState(msg as Extract<ServerMsg, { t: 'state' }>)
        break
      case 'prompt':
        this.prompt = msg as FPrompt
        this.answered = null
        break
      case 'request': {
        const r = msg as FRequest
        if (r.kind === 'reveal' && !r.options.some((o) => o.card)) {
          const items = r.options.map((o) => o.label).filter((l) => l && !/^=+.*=+$/.test(l.trim()))
          this.infos.push([r.message?.replace(/\s+/g, ' ').trim(), items.join(', ')].filter(Boolean).join(': '))
          this.send({ t: 'reply', id: r.id, value: r.default ?? [] })
          break
        }
        this.requests.set(r.id, r)
        break
      }
      case 'playable':
        this.playable = ((msg.cards as { ref: number }[]) ?? []).map((r) => r.ref)
        this.playableStale = false
        break
      case 'log': {
        const entries = (msg.entries as { entry: { type: string; message: string } }[]) ?? []
        if (msg.full) this.log = []
        const turn = (this.objs.get(this.root)?.Turn as number | undefined) ?? 0
        for (const e of entries) this.log.push({ id: ++this.logId, turn, type: e.entry.type, text: e.entry.message })
        if (this.log.length > 400) this.log = this.log.slice(-400)
        break
      }
      case 'gameOver': {
        const score = (msg.score as { player: { ref: number }; won: number }[]) ?? []
        this.gameOver = { winners: score.filter((s) => s.won > 0).map((s) => s.player.ref) }
        this.status = 'over'
        break
      }
      case 'notice':
        this.notice = { title: msg.title as string | undefined, message: msg.message as string | undefined, error: !!msg.error }
        break
      case 'error':
        this.notice = { message: String(msg.message ?? ''), error: true }
        break
      default:
        return
    }
    this.changed()
  }

  private applyState(msg: Extract<ServerMsg, { t: 'state' }>) {
    const m = msg as unknown as {
      full: boolean
      root: number
      newObjects: Record<string, FProps>
      deltas: Record<string, Record<string, unknown>>
      visible: number[]
      localPlayers: number[]
      events: FEvent[]
    }
    this.lastStateAt = Date.now()
    if (this.rebuildSince) this.scheduleRebuildCheck()
    if (m.full) {
      // a whole new picture (reconnect, resync): show it once it is complete
      if (this.objs.size) this.startRebuild()
      this.objs.clear()
      this.prompt = null
      this.playable = []
      this.gameOver = null
    }
    this.root = m.root
    for (const [k, props] of Object.entries(m.newObjects ?? {})) {
      const o: FProps = {}
      for (const [name, v] of Object.entries(props)) if (v !== null) o[name] = v
      this.objs.set(Number(k), o)
    }
    for (const [k, props] of Object.entries(m.deltas ?? {})) {
      const prev = this.objs.get(Number(k))
      if (!prev) continue
      // copy-on-write: views built from the old object stay unchanged
      const o: FProps = { ...prev }
      for (const [name, v] of Object.entries(props)) {
        if (v === null) delete o[name]
        else o[name] = v
      }
      this.objs.set(Number(k), o)
    }
    this.visible = new Set(m.visible ?? [])
    if (m.localPlayers?.length) this.me = m.localPlayers[0]
    if (m.events?.length) {
      this.events = [...this.events, ...m.events].slice(-200)
      this.eventTick++
    }
    const g = this.objs.get(this.root)
    if (g?.GameOver && this.status !== 'over') {
      this.status = 'over'
      this.gameOver ??= { winners: [] }
    }
  }

  takeEvents(): FEvent[] {
    const e = this.events
    this.events = []
    return e
  }
}

// ------------------------------------------------------------------ registry

const sessions = new Map<string, ForgeSession>()

export function registerSession(id: string, s: ForgeSession) {
  sessions.set(id, s)
}

export function getSession(id: string): ForgeSession | undefined {
  return sessions.get(id)
}

export function dropSession(id: string) {
  sessions.delete(id)
}
