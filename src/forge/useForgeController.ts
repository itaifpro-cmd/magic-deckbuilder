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
import { idToken } from './start'

export interface RemoteControls {
  ok: () => void
  cancel: () => void
  endTurn: () => void
  /** click on a card, player or stack item */
  select: (ref: TargetRef) => void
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
      if (session.version !== v || session.prompt !== p) return
      passedAt.current = v
      session.ok()
    }, 350)
    return () => window.clearTimeout(t)
  }, [session, state, autoPassOn])

  const remote = useMemo<RemoteControls | null>(() => {
    if (!session) return null
    return {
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

  const dispatch = useCallback(
    (action: GameAction, opts: { undoable?: boolean; silent?: boolean } = {}) => {
      const s = session
      const b = builtRef.current
      if (!s || !b) return false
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
        case 'tapForMana':
          s.selectCard(Number(action.cardId))
          return true
        case 'concede':
          s.concede()
          return true
        default:
          if (!opts.silent) toast.info('In Forge-Partien setzt Forge die Regeln um – Karten lassen sich nicht von Hand verschieben.')
          return false
      }
    },
    [session],
  )

  // dev-only handle for end-to-end tests / debugging in the console
  useEffect(() => {
    if (!import.meta.env.DEV) return
    ;(window as unknown as { __mf?: unknown }).__mf = { state, dispatch, session }
  }, [state, dispatch, session])

  const humanActing = state && !state.finished && (state.pending?.playerId === state.players.find((p) => p.isHuman)?.id || state.remote?.prompt) ? state.players.find((p) => p.isHuman)?.id ?? null : null

  return {
    state,
    error,
    humanActing,
    dispatch,
    // Forge owns the game: no local history and no pause
    undo: () => undefined,
    redo: () => undefined,
    canUndo: false,
    canRedo: false,
    paused: false,
    setPaused: () => undefined,
    eventTick: eventsBox.tick,
    events: eventsBox.events,
    remote,
  }
}
