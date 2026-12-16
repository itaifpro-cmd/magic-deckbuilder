/**
 * GameController for a game that Forge runs: the board stays the same, the rules come from Forge.
 * Our actions become Forge's clicks (select card / player, OK, Cancel, end turn) and our dialogs
 * answer Forge's requests.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { CardDef, GameAction, GameEvent, GameState, TargetRef } from '@/engine/types'
import { toast } from '@/components/ui/toast'
import { useGames } from '@/store/games'
import { usePlayers } from '@/store/players'
import { useSettings } from '@/store/settings'
import type { GameController } from '@/game/useGameController'
import { buildMatchRecord, buildMeta } from '@/game/meta'
import { deriveSpotlights, useSpotlight } from '@/game/spotlight'
import { buildState, eventsFrom, replyFor, type Built } from './adapter'
import { loadForgeDefs } from './defs'
import { forgeMeta } from './store'
import { ForgeSession, getSession, registerSession } from './session'
import { GameDump } from './dump'
import { MANUAL_ACTIONS, ManualError, applyManual } from './manual'
import { idToken } from './start'

export interface RemoteControls {
  ok: () => void
  cancel: () => void
  endTurn: () => void
  /** click on a card, player or stack item */
  select: (ref: TargetRef) => void
  /** play a card or use its ability (saves the board first, for undo) */
  play: (cardId: string) => void
}

export function useForgeController(id: string): GameController & { remote: RemoteControls | null } {
  const meta = useMemo(() => forgeMeta(id), [id])
  const [session, setSession] = useState<ForgeSession | null>(() => getSession(id) ?? null)
  const [defs, setDefs] = useState<Record<string, CardDef>>({})
  const [built, setBuilt] = useState<Built | null>(null)
  const [error, setError] = useState<string | null>(meta ? null : 'Diese Forge-Partie wurde nicht gefunden.')
  const [eventsBox, setEventsBox] = useState<{ tick: number; events: GameEvent[] }>({ tick: 0, events: [] })
  const builtRef = useRef<Built | null>(null)
  const recorded = useRef(false)
  const metaTimer = useRef<number | undefined>(undefined)
  const spotOn = useSettings((s) => (s.eventSpotlight ?? 'full') !== 'off')
  const stackCache = useRef(new Map())

  // reattach after a reload: the game keeps running on the server for a while
  useEffect(() => {
    if (!meta || session) return
    const s = new ForgeSession()
    s.tokenSource = idToken
    s.gameId = meta.gameId
    registerSession(id, s)
    setSession(s)
    void (async () => {
      try {
        await s.connect(await idToken())
        s.send({ t: 'gw.resume', gameId: meta.gameId })
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e))
      }
    })()
  }, [id, meta, session])

  // card data (images, names) – the board works without it, it just looks plainer
  useEffect(() => {
    if (!meta) return
    let alive = true
    loadForgeDefs(meta.names)
      .then((d) => alive && setDefs(d))
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [meta])

  // mirror Forge's state into a GameState
  useEffect(() => {
    if (!session || !meta) return
    const update = () => {
      const prev = builtRef.current
      let next: Built
      try {
        next = buildState(session, { meta, defs }, prev?.state ?? null)
      } catch (e) {
        console.error('[forge] state mapping failed', e)
        return
      }
      builtRef.current = next
      setBuilt(next)
      const evs = eventsFrom(session.takeEvents(), next)
      next.state.events = evs
      if (evs.length) {
        setEventsBox((b) => ({ tick: b.tick + 1, events: evs }))
        if (spotOn && prev) {
          try {
            const spots = deriveSpotlights(prev.state, next.state, evs, stackCache.current)
            if (spots.length) useSpotlight.getState().push(spots)
          } catch {
            /* announcements are optional */
          }
        }
      }
      if (session.status === 'error' || session.status === 'closed') setError(session.error ?? 'Die Verbindung zu Forge ist beendet.')
      else setError(null)
      for (const info of session.infos.splice(0)) toast.info(info)
      if (session.notice?.error && session.notice.message) {
        toast.error(session.notice.message)
        session.notice = null
      }
      window.clearTimeout(metaTimer.current)
      metaTimer.current = window.setTimeout(() => useGames.getState().upsertMeta(buildMeta(next.state)), 1500)
    }
    update()
    return session.subscribe(update)
  }, [session, meta, defs, spotOn])

  useEffect(() => () => window.clearTimeout(metaTimer.current), [])

  useEffect(() => {
    useSpotlight.getState().clear()
    return () => useSpotlight.getState().clear()
  }, [id])

  const state: GameState | null = built?.state.players.length ? built.state : null

  // result, once
  useEffect(() => {
    if (!state?.finished || recorded.current) return
    recorded.current = true
    if (useGames.getState().history.some((h) => h.id === state.id)) return
    usePlayers.getState().recordResult(
      state.players.map((p) => p.id),
      state.winnerId,
    )
    useGames.getState().addHistory(buildMatchRecord(state))
    useGames.getState().upsertMeta(buildMeta(state))
  }, [state])

  // pass on our own while there is nothing to play – Forge's stops would otherwise ask at every one
  const autoPassOn = meta?.autoPass ?? useSettings.getState().autoPass
  const passedAt = useRef(-1)
  /** set while a manual change or undo waits for its turn – no passing on our own meanwhile */
  const holding = useRef(0)
  useEffect(() => {
    if (!session || !autoPassOn || !state || state.finished) return
    const p = session.prompt
    if (!p?.priority || !p.ok.enabled || p.paying || session.requests.size || session.status !== 'running') return
    const me = state.players.find((pl) => pl.isHuman)?.id
    const top = state.stack[state.stack.length - 1]
    const nothingToDo = session.playable.length === 0 || (!!top && top.controller === me)
    if (!nothingToDo) return
    const v = session.version
    if (passedAt.current === v) return
    const t = window.setTimeout(() => {
      // still the same question?
      if (session.version !== v || session.prompt !== p || holding.current) return
      passedAt.current = v
      session.ok()
    }, 350)
    return () => window.clearTimeout(t)
  }, [session, state, autoPassOn])

  const playRef = useRef<(cardId: string) => void>(() => undefined)
  const remote = useMemo<RemoteControls | null>(() => {
    if (!session) return null
    return {
      play: (cardId) => playRef.current(cardId),
      ok: session.ok,
      cancel: session.cancel,
      endTurn: session.endTurn,
      select: (ref) => {
        if (ref.kind === 'card') session.selectCard(Number(ref.id))
        else if (ref.kind === 'stack') session.selectStackItem(Number(ref.id))
        else {
          const key = builtRef.current?.keyOfPlayer(ref.id)
          if (key != null) session.selectPlayer(key)
        }
      },
    }
  }, [session])

  // ---------------------------------------------------------------- manual changes and undo
  // Both go through Forge's game-state text: read it, change it (or take an older one), hand it back.
  const undoStack = useRef<string[]>([])
  const redoStack = useRef<string[]>([])
  const [history, setHistory] = useState({ undo: 0, redo: 0 })
  const queue = useRef<Promise<unknown>>(Promise.resolve())
  const syncHistory = () => setHistory({ undo: undoStack.current.length, redo: redoStack.current.length })
  /** runs board changes one after another */
  const serial = useCallback(<T,>(fn: () => Promise<T>): Promise<T> => {
    const next = queue.current.then(fn, fn)
    queue.current = next.catch(() => undefined)
    return next
  }, [])
  const stackEmpty = () => (builtRef.current?.state.stack.length ?? 0) === 0
  const remember = (text: string) => {
    if (undoStack.current[undoStack.current.length - 1] === text) return
    undoStack.current.push(text)
    if (undoStack.current.length > 40) undoStack.current.shift()
    redoStack.current = []
    syncHistory()
  }
  /**
   * Forge may only rebuild the board while the game waits for us: otherwise the AI is in the middle of
   * its own move. Waits (up to half a minute) until we hold priority; we don't pass meanwhile.
   */
  const whenOurs = async <T,>(s: ForgeSession, fn: () => Promise<T>): Promise<T | undefined> => {
    holding.current++
    try {
      for (let i = 0; i < 150 && !(s.prompt?.priority && s.status === 'running'); i++) await new Promise((r) => setTimeout(r, 200))
      if (!s.prompt?.priority) {
        toast.info('Forge ist gerade beschäftigt – versuch es gleich noch einmal.')
        return undefined
      }
      const out = await fn()
      // give the rebuilt board a moment to arrive before passing on our own again
      await new Promise((r) => setTimeout(r, 600))
      return out
    } finally {
      holding.current--
    }
  }
  /** a snapshot before one of our own moves, so it can be taken back */
  const snapshot = useCallback(async () => {
    // only while the game waits for us (not during the mulligan or someone else's move)
    if (!session || !stackEmpty() || !session.prompt?.priority) return
    try {
      remember(await session.dumpState())
    } catch {
      /* no undo for this move */
    }
  }, [session])

  const runManual = useCallback(
    (action: GameAction) =>
      serial(async () => {
        const s = session
        const b = builtRef.current
        if (!s || !b) return
        await whenOurs(s, async () => {
          if (!stackEmpty()) {
            toast.info('Von Hand ändern geht in Forge-Partien, sobald der Stapel leer ist.')
            return
          }
          try {
            const before = await s.dumpState()
            const d = new GameDump(before)
            applyManual(d, s, builtRef.current ?? b, action)
            remember(before)
            s.restoreState(d.toString())
          } catch (e) {
            toast.error(e instanceof ManualError || e instanceof Error ? e.message : 'Änderung fehlgeschlagen.')
          }
        })
      }),
    [session, serial],
  )

  const travel = useCallback(
    (from: { current: string[] }, to: { current: string[] }) =>
      serial(async () => {
        const s = session
        if (!s || !from.current.length) return
        await whenOurs(s, async () => {
          if (!stackEmpty()) {
            toast.info('Rückgängig geht in Forge-Partien, sobald der Stapel leer ist.')
            return
          }
          try {
            const now = await s.dumpState()
            const target = from.current.pop()!
            to.current.push(now)
            syncHistory()
            s.restoreState(target)
          } catch (e) {
            toast.error(e instanceof Error ? e.message : 'Rückgängig fehlgeschlagen.')
          }
        })
      }),
    [session, serial],
  )
  const undo = useCallback(() => void travel(undoStack, redoStack), [travel])
  playRef.current = (cardId: string) =>
    void serial(async () => {
      await snapshot()
      session?.selectCard(Number(cardId))
    })
  const redo = useCallback(() => void travel(redoStack, undoStack), [travel])

  const dispatch = useCallback(
    (action: GameAction, opts: { undoable?: boolean; silent?: boolean } = {}) => {
      const s = session
      const b = builtRef.current
      if (!s || !b) return false
      if (MANUAL_ACTIONS.has(action.type)) {
        void runManual(action)
        return true
      }
      switch (action.type) {
        case 'answer': {
          if (action.decisionId.startsWith('forge-keep')) {
            if (action.answer.kind === 'mulligan') (action.answer.keep ? s.ok : s.cancel)()
            return true
          }
          const req = s.request
          if (!req || action.decisionId !== `forge-req-${req.id}`) return false
          const value = replyFor(req, action.answer, b.state.cards)
          if (value === undefined) return false
          s.reply(req.id, value)
          return true
        }
        case 'pass':
          s.ok()
          return true
        case 'passUntil':
          s.endTurn()
          return true
        case 'playLand':
        case 'cast':
        case 'activate':
          void serial(async () => {
            await snapshot()
            s.selectCard(Number(action.cardId))
          })
          return true
        case 'tapForMana':
          s.selectCard(Number(action.cardId))
          return true
        case 'concede':
          s.concede()
          return true
        default:
          if (!opts.silent) toast.info('Diese Aktion gibt es in Forge-Partien nicht.')
          return false
      }
    },
    [session, runManual, serial, snapshot],
  )

  // dev-only handle for end-to-end tests / debugging in the console
  useEffect(() => {
    if (!import.meta.env.DEV) return
    ;(window as unknown as { __mf?: unknown }).__mf = { state, dispatch, session, remote }
  }, [state, dispatch, session, remote])

  const humanActing = state && !state.finished && (state.pending?.playerId === state.players.find((p) => p.isHuman)?.id || state.remote?.prompt) ? state.players.find((p) => p.isHuman)?.id ?? null : null

  return {
    state,
    error,
    humanActing,
    dispatch,
    // undo and redo restore Forge's board from saved game states; Forge owns the pace: no pause
    undo,
    redo,
    canUndo: history.undo > 0,
    canRedo: history.redo > 0,
    paused: false,
    setPaused: () => undefined,
    eventTick: eventsBox.tick,
    events: eventsBox.events,
    remote,
  }
}
