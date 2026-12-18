/**
 * Runs a game: loads it, drives AI/automatic steps with pacing, applies human
 * actions, keeps undo/redo snapshots and autosaves to IndexedDB.
 *
 * Undo history: before every human action (passing included) the current state is
 * saved. Undo goes back one such decision at a time (the AI's moves in between are
 * undone with it), Redo walks forward again until a new action is taken.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import type { GameAction, GameEvent, GameState, StackItem } from '@/engine/types'
import { loadGameState, saveGameState, useGames } from '@/store/games'
import { usePlayers } from '@/store/players'
import { SPEED_FACTOR, useSettings } from '@/store/settings'
import { toast } from '@/components/ui/toast'
import { applySafe, humanToActSafe, stepSafe } from './engineSafe'
import { buildMatchRecord, buildMeta } from './meta'
import type { RemoteControls } from '@/forge/useForgeController'
import { deriveSpotlights, useSpotlight, type Spotlight } from './spotlight'

const MAX_UNDO = 100

export interface GameController {
  state: GameState | null
  error: string | null
  /** id of the human who has to act right now (null while AI is thinking) */
  humanActing: string | null
  dispatch: (action: GameAction, opts?: { undoable?: boolean; silent?: boolean }) => boolean
  undo: () => void
  redo: () => void
  canUndo: boolean
  canRedo: boolean
  /** AI and automatic steps stop while paused (manual corrections in peace) */
  paused: boolean
  setPaused: (v: boolean) => void
  /** monotonically increasing counter, bumps whenever new events arrive */
  eventTick: number
  events: GameEvent[]
  /** Set when a remote engine (Forge) runs the game: the board's clicks go to it directly. */
  remote?: RemoteControls | null
}

export function useGameController(id: string): GameController {
  const [state, setState] = useState<GameState | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [undoCount, setUndoCount] = useState(0)
  const [redoCount, setRedoCount] = useState(0)
  const [paused, setPaused] = useState(false)
  const [eventsBox, setEventsBox] = useState<{ tick: number; events: GameEvent[] }>({ tick: 0, events: [] })
  const stateRef = useRef<GameState | null>(null)
  const undoStack = useRef<GameState[]>([])
  const redoStack = useRef<GameState[]>([])
  const syncHistory = useCallback(() => {
    setUndoCount(undoStack.current.length)
    setRedoCount(redoStack.current.length)
  }, [])
  const nextDelay = useRef(0)
  const saveTimer = useRef<number | undefined>(undefined)
  const recorded = useRef(false)
  const speed = useSettings((s) => s.gameSpeed)
  const factor = SPEED_FACTOR[speed]
  const isDemo = id === 'demo' || id === 'demo-end'
  const spotMode = useSettings((s) => s.eventSpotlight ?? 'full')
  const spotOn = spotMode !== 'off'
  // engine waits while announcements are queued (the one on screen may still run)
  const spotBusy = useSpotlight((s) => s.queue.length > 0)
  const stackCache = useRef(new Map<string, StackItem>())
  const announce = useCallback(
    (prev: GameState, next: GameState, events: GameEvent[] | undefined): Spotlight[] => {
      if (!spotOn || !events?.length || prev === next) return []
      try {
        return deriveSpotlights(prev, next, events, stackCache.current)
      } catch (e) {
        if (import.meta.env.DEV) console.warn('[spotlight]', e)
        return []
      }
    },
    [spotOn],
  )

  const persist = useCallback(
    (s: GameState) => {
      if (isDemo) return
      window.clearTimeout(saveTimer.current)
      saveTimer.current = window.setTimeout(() => {
        void saveGameState(s).catch(() => toast.error('Speichern fehlgeschlagen'))
        useGames.getState().upsertMeta(buildMeta(s))
      }, 400)
    },
    [isDemo],
  )

  const commit = useCallback(
    (s: GameState, events?: GameEvent[]) => {
      stateRef.current = s
      setState(s)
      const ev = events ?? s.events ?? []
      if (ev.length) setEventsBox((b) => ({ tick: b.tick + 1, events: ev }))
      persist(s)
    },
    [persist],
  )

  // load
  useEffect(() => {
    let alive = true
    recorded.current = false
    undoStack.current = []
    redoStack.current = []
    setUndoCount(0)
    setRedoCount(0)
    setPaused(false)
    const load = isDemo
      ? import('./mock').then((m) => {
          const g = m.createMockGame()
          // 'demo-end' previews the result screen
          return id === 'demo-end' ? { ...g, finished: true, winnerId: g.players[0].id, players: g.players.map((p, i) => (i === 3 ? { ...p, eliminated: true, eliminatedTurn: 6, life: 0 } : p)) } : g
        })
      : loadGameState(id)
    load
      .then((s) => {
        if (!alive) return
        if (!s) setError('Diese Partie wurde nicht gefunden.')
        else {
          recorded.current = s.finished && useGames.getState().history.some((h) => h.id === s.id)
          commit(s, [])
        }
      })
      .catch(() => alive && setError('Die Partie konnte nicht geladen werden.'))
    return () => {
      alive = false
    }
  }, [id, isDemo, commit])

  // flush pending save when leaving
  useEffect(
    () => () => {
      window.clearTimeout(saveTimer.current)
      const s = stateRef.current
      if (s && !isDemo) {
        void saveGameState(s)
        useGames.getState().upsertMeta(buildMeta(s))
      }
    },
    [isDemo],
  )

  // automatic progress (AI turns, step transitions, triggers)
  useEffect(() => {
    if (!state || state.finished || paused) return
    if (humanToActSafe(state)) return
    if (spotOn && spotBusy) return // let the announcements catch up first
    const t = window.setTimeout(() => {
      let s = stateRef.current
      if (!s || s !== state) return
      const collected: GameEvent[] = []
      const spots: Spotlight[] = []
      let delay = 0
      for (let i = 0; i < 400; i++) {
        const before = s
        const r = stepSafe(s)
        if (!r) {
          setError('Die Regel-Engine ist auf einen Fehler gestoßen. Du kannst mit Rückgängig weitermachen.')
          break
        }
        if (!r.changed) {
          s = r.state
          break
        }
        s = r.state
        if (s.events?.length) {
          collected.push(...s.events)
          spots.push(...announce(before, s, s.events))
        }
        if (r.delay > 40) {
          delay = r.delay
          break
        }
        if (s.finished || humanToActSafe(s)) break
        if (spots.some((x) => !x.subtle)) break // show it before the AI continues
      }
      nextDelay.current = delay
      if (spots.length) useSpotlight.getState().push(spots)
      if (s !== stateRef.current) commit(s, collected)
    }, nextDelay.current * factor)
    nextDelay.current = 0
    return () => window.clearTimeout(t)
  }, [state, factor, commit, spotOn, spotBusy, announce, paused])

  // announcements belong to this game only
  useEffect(() => {
    useSpotlight.getState().clear()
    stackCache.current.clear()
    return () => useSpotlight.getState().clear()
  }, [id])

  // record result once
  useEffect(() => {
    if (!state?.finished || recorded.current || isDemo) return
    recorded.current = true
    usePlayers.getState().recordResult(
      state.players.map((p) => p.id),
      state.winnerId,
    )
    useGames.getState().addHistory(buildMatchRecord(state))
    useGames.getState().upsertMeta(buildMeta(state))
  }, [state, isDemo])

  const dispatch = useCallback(
    (action: GameAction, opts: { undoable?: boolean; silent?: boolean } = {}) => {
      const s = stateRef.current
      if (!s) return false
      const r = applySafe(s, action)
      if (r.error) {
        if (!opts.silent) toast.error(r.error)
        return false
      }
      if (opts.undoable !== false && r.state !== s) {
        undoStack.current.push(s)
        if (undoStack.current.length > MAX_UNDO) undoStack.current.shift()
        redoStack.current = []
        syncHistory()
      }
      setError(null)
      const spots = announce(s, r.state, r.state.events)
      if (spots.length) useSpotlight.getState().push(spots)
      commit(r.state)
      return true
    },
    [commit, announce, syncHistory],
  )

  // "Jede Phase selbst durchgehen" applies at once, also to a game under way
  const stepByStep = useSettings((x) => x.stepByStep ?? false)
  useEffect(() => {
    const s = stateRef.current
    if (!s || s.finished || !!s.rules.stepByStep === stepByStep) return
    commit({ ...s, rules: { ...s.rules, stepByStep } }, [])
  }, [state, stepByStep, commit])

  const undo = useCallback(() => {
    const prev = undoStack.current.pop()
    if (!prev) return
    const cur = stateRef.current
    if (cur) redoStack.current.push(cur)
    syncHistory()
    nextDelay.current = 0
    setError(null)
    useSpotlight.getState().clear()
    commit(prev, [])
    toast.status('undo', `Rückgängig – noch ${undoStack.current.length} Schritt${undoStack.current.length === 1 ? '' : 'e'} zurück möglich`)
  }, [commit, syncHistory])

  const redo = useCallback(() => {
    const next = redoStack.current.pop()
    if (!next) return
    const cur = stateRef.current
    if (cur) undoStack.current.push(cur)
    syncHistory()
    nextDelay.current = 0
    setError(null)
    useSpotlight.getState().clear()
    commit(next, [])
    toast.status('undo', `Wiederhergestellt – noch ${redoStack.current.length} Schritt${redoStack.current.length === 1 ? '' : 'e'} vor möglich`)
  }, [commit, syncHistory])

  // dev-only handle for end-to-end tests / debugging in the console
  useEffect(() => {
    if (!import.meta.env.DEV) return
    ;(window as unknown as { __mf?: unknown }).__mf = { state, dispatch }
  }, [state, dispatch])

  return {
    state,
    error,
    humanActing: state ? humanToActSafe(state) : null,
    dispatch,
    undo,
    redo,
    canUndo: undoCount > 0,
    canRedo: redoCount > 0,
    paused,
    setPaused,
    eventTick: eventsBox.tick,
    events: eventsBox.events,
  }
}
