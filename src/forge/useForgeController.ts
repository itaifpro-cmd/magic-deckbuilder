/**
 * GameController for a game that Forge runs: the board stays the same, the rules come from Forge.
 * Our actions become Forge's clicks (select card / player, OK, Cancel, end turn) and our dialogs
 * answer Forge's requests.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { CardDef, GameAction, GameEvent, GameState, TargetRef } from '@/engine/types'
import { toast } from '@/components/ui/toast'
import { cardName } from '@/game/engineSafe'
import { useGames } from '@/store/games'
import { usePlayers } from '@/store/players'
import { useSettings } from '@/store/settings'
import type { GameController } from '@/game/useGameController'
import { buildMatchRecord, buildMeta } from '@/game/meta'
import { deriveSpotlights, useSpotlight } from '@/game/spotlight'
import { buildState, eventsFrom, replyFor, withStateEvents, type Built } from './adapter'
import { loadForgeDefs } from './defs'
import { forgeMeta } from './store'
import { ForgeSession, getSession, registerSession } from './session'
import { GameDump } from './dump'
import { MANUAL_ACTIONS, ManualError, applyManual } from './manual'
import { idToken } from './start'
import { threatTo } from '@/engine/threat'

export interface RemoteControls {
  ok: () => void
  cancel: () => void
  endTurn: () => void
  /** click on a card, player or stack item */
  select: (ref: TargetRef) => void
  /** play a card or use its ability (saves the board first, for undo); `target` is picked when Forge asks for one */
  play: (cardId: string, target?: TargetRef) => void
  /** combat by drag and drop: let a creature attack `target` (player, planeswalker) or block the attacker `target` */
  assign: (cardId: string, target: TargetRef) => void
  /** stop passing on our own ("until end of turn", "until my turn") */
  stopSkip: () => void
}

type SkipUntil = 'endOfTurn' | 'myTurn'
/** who plays after `id` (seat order, skipping players who are out) */
function nextPlayer(s: GameState, id: string): string | undefined {
  const alive = s.players.filter((p) => !p.eliminated || p.id === id)
  const i = alive.findIndex((p) => p.id === id)
  return i < 0 ? undefined : alive[(i + 1) % alive.length]?.id
}
/** Forge's phases with a priority stop (untap and cleanup have none) */
const EVERY_PHASE = ['UPKEEP', 'DRAW', 'MAIN1', 'COMBAT_BEGIN', 'COMBAT_DECLARE_ATTACKERS', 'COMBAT_DECLARE_BLOCKERS', 'COMBAT_FIRST_STRIKE_DAMAGE', 'COMBAT_DAMAGE', 'COMBAT_END', 'MAIN2', 'END_OF_TURN']
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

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
  /** until when state changes are a rebuilt board (manual change, undo) rather than play */
  const quiet = useRef(0)
  /** set while Forge rebuilds the board; the first complete picture afterwards brings no events */
  const settling = useRef(false)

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
      // Forge is rebuilding the board (undo, manual change, reconnect): keep showing the last complete one
      if (prev && session.rebuilding) {
        session.takeEvents()
        settling.current = true
        if (session.status === 'error' || session.status === 'closed') setError(session.error ?? 'Die Verbindung zu Forge ist beendet.')
        return
      }
      // the rebuilt board arrives as one picture: nothing in it is a game event
      const rebuilt = settling.current
      settling.current = false
      if (rebuilt) {
        // stragglers of the rebuild are no game events either
        quiet.current = Math.max(quiet.current, Date.now() + 1200)
        stackCache.current.clear()
        useSpotlight.getState().clear()
      }
      let next: Built
      try {
        next = buildState(session, { meta, defs }, prev?.state ?? null)
      } catch (e) {
        console.error('[forge] state mapping failed', e)
        return
      }
      builtRef.current = next
      setBuilt(next)
      // dropped onto a target: answer Forge's target question with it
      const dt = dropTarget.current
      const rp = next.state.remote?.prompt
      if (dt && (Date.now() > dt.until || session.status !== 'running')) dropTarget.current = null
      else if (dt && rp && !rp.priority) {
        const want = dt.ref.kind === 'player' ? `player:${dt.ref.id}` : `card:${dt.ref.id}`
        if (rp.selectable.includes(want) && !rp.highlighted.includes(want)) {
          dropTarget.current = null
          if (dt.ref.kind === 'card') session.selectCard(Number(dt.ref.id))
          else {
            const key = next.keyOfPlayer(dt.ref.id)
            if (key != null) session.selectPlayer(key)
          }
        }
      }
      const forgeEvs = eventsFrom(session.takeEvents(), next)
      // a board rebuilt by hand or undo is no game event: no animations for it
      const evs = rebuilt || quiet.current > Date.now() ? [] : withStateEvents(prev?.state ?? null, next.state, forgeEvs)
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

  const rawState: GameState | null = built?.state.players.length ? built.state : null

  // ---------------------------------------------------------------- passing until the end of the turn / my turn
  // Forge's own "end turn" yield stops whenever an opponent casts something and only lasts one turn,
  // so we pass ourselves at every priority until the wish is met.
  const [skip, setSkip] = useState<{ until: SkipUntil; turn: number; ignore: string | null } | null>(null)
  const skipRef = useRef(skip)
  skipRef.current = skip
  const stopSkip = useCallback(() => setSkip(null), [])
  const state: GameState | null = useMemo(
    () => (rawState && skip && rawState.remote ? { ...rawState, remote: { ...rawState.remote, skipping: skip.until } } : rawState),
    [rawState, skip],
  )
  const skippedAt = useRef(-1)
  useEffect(() => {
    if (!session || !skip || !rawState) return
    const me = rawState.players.find((pl) => pl.isHuman)?.id
    if (rawState.finished || me == null || rawState.players.find((pl) => pl.id === me)?.eliminated) return setSkip(null)
    // wish met: the turn is over (and, for "until my turn", it is ours now)
    if (rawState.turn !== skip.turn && (skip.until === 'endOfTurn' || rawState.activePlayerId === me)) return setSkip(null)
    // something concerns us (attack, a spell aimed at us or our cards, a board wipe): we decide again
    const threat = threatTo(rawState, me)
    if (threat && threat !== skip.ignore) {
      toast.info(`Passen gestoppt: ${threat}`)
      return setSkip(null)
    }
    // "until my turn": in the end step of the player right before us we may still want to use open mana
    const p0 = session.prompt
    if (skip.until === 'myTurn' && rawState.step === 'end' && !rawState.stack.length && p0?.priority && !session.waiting && !session.playableStale && session.playable.length > 0 && nextPlayer(rawState, rawState.activePlayerId) === me) {
      toast.info('Passen gestoppt: Letzte Gelegenheit vor deinem Zug.')
      return setSkip(null)
    }
    const p = session.prompt
    if (!p || !p.ok.enabled || p.paying || session.waiting || session.requests.size || session.status !== 'running') return
    // pass at every priority; on our own turn also declare no attackers. Blocking stays the player's choice.
    const noAttack = !p.priority && rawState.step === 'declareAttackers' && rawState.activePlayerId === me && !(rawState.combat?.attackers.length)
    if (!p.priority && !noAttack) return
    const v = session.version
    if (skippedAt.current === v) return
    const t = window.setTimeout(() => {
      if (session.version !== v || session.prompt !== p || !skipRef.current || holding.current) return
      skippedAt.current = v
      session.ok()
    }, 150)
    return () => window.clearTimeout(t)
  }, [session, skip, rawState])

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
  const stepByStep = useSettings((x) => x.stepByStep ?? false)
  const autoPassOn = (meta?.autoPass ?? useSettings.getState().autoPass) && !stepByStep
  const passedAt = useRef(-1)
  /** set while a manual change or undo waits for its turn – no passing on our own meanwhile */
  const holding = useRef(0)
  useEffect(() => {
    if (!session || !autoPassOn || !state || state.finished || skip) return
    const p = session.prompt
    if (!p?.priority || !p.ok.enabled || p.paying || session.waiting || session.requests.size || session.status !== 'running') return
    const me = state.players.find((pl) => pl.isHuman)?.id
    const top = state.stack[state.stack.length - 1]
    // going to combat is always the player's call; and at the beginning of our combat Forge asks nothing by
    // default – a priority prompt there is the old one, and an OK on it would answer the attack prompt
    if (!top && state.activePlayerId === me && (state.step === 'main1' || state.step === 'beginCombat')) return
    const nothingToDo = (!session.playableStale && session.playable.length === 0) || (!!top && top.controller === me)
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
  }, [session, state, autoPassOn, skip])

  // "Jede Phase selbst durchgehen": Forge stops at every phase, in our turns and the opponents'
  const stopsSent = useRef<boolean | null>(null)
  const ready = !!rawState
  useEffect(() => {
    if (!session || !ready || session.status !== 'running') return
    // a fresh Forge profile has Forge's default stops: only send when they differ or the setting changed
    if (stopsSent.current === stepByStep || (stopsSent.current === null && !stepByStep)) {
      stopsSent.current = stepByStep
      return
    }
    stopsSent.current = stepByStep
    const phases = stepByStep ? EVERY_PHASE : null
    session.send({ t: 'setStops', mine: true, phases })
    session.send({ t: 'setStops', mine: false, phases })
  }, [session, ready, stepByStep])

  // pay mana on our own: Forge's "Auto" button while it asks for mana
  const autoPay = useSettings((x) => x.autoPayMana ?? true)
  useEffect(() => {
    if (!session || !state || state.finished) return
    const p = session.prompt
    if (manualPay.current === 'armed' && p?.paying) manualPay.current = 'paying'
    if (manualPay.current === 'paying' && !p?.paying) manualPay.current = null
    if (!autoPay || manualPay.current || !p?.paying || !p.ok.enabled || session.waiting || session.requests.size) return
    const v = session.version
    if (paidAt.current === v) return
    const t = window.setTimeout(() => {
      if (session.version !== v || session.prompt !== p) return
      paidAt.current = v
      session.ok()
      const lp = lastPlay.current
      if (lp && !lp.announced) {
        lp.announced = true
        const name = builtRef.current?.state ? cardName(builtRef.current.state, lp.cardId) : 'Karte'
        if (lp.undoable) toast.info(`Mana für ${name} automatisch bezahlt`, { label: 'Mana neu wählen', onClick: () => repayRef.current() })
      }
    }, 200)
    return () => window.clearTimeout(t)
  }, [session, state, autoPay])

  const playRef = useRef<(cardId: string, target?: TargetRef) => void>(() => undefined)
  const lastPlay = useRef<{ cardId: string; target?: TargetRef; undoable: boolean; announced: boolean } | null>(null)
  /** 'armed': the next payment is by hand; 'paying': it is under way */
  const manualPay = useRef<'armed' | 'paying' | null>(null)
  const repayRef = useRef<() => void>(() => undefined)
  const paidAt = useRef(-1)
  /** the card or player a card was dropped on: chosen as soon as Forge asks for a target */
  const dropTarget = useRef<{ ref: TargetRef; until: number } | null>(null)
  const assignRef = useRef<(cardId: string, target: TargetRef) => void>(() => undefined)
  const remote = useMemo<RemoteControls | null>(() => {
    if (!session) return null
    return {
      play: (cardId, target) => playRef.current(cardId, target),
      assign: (cardId, target) => assignRef.current(cardId, target),
      stopSkip,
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
  }, [session, stopSkip])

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
  /** a snapshot before one of our own moves, so it can be taken back; whether there is one */
  const snapshot = useCallback(async () => {
    // only while the game waits for us (not during the mulligan or someone else's move)
    if (!session || !stackEmpty() || !session.prompt?.priority) return false
    try {
      remember(await session.dumpState())
      return true
    } catch {
      return false /* no undo for this move */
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
            quiet.current = Date.now() + 2500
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
            quiet.current = Date.now() + 2500
            useSpotlight.getState().clear()
            s.restoreState(target)
          } catch (e) {
            toast.error(e instanceof Error ? e.message : 'Rückgängig fehlgeschlagen.')
          }
        })
      }),
    [session, serial],
  )
  const undo = useCallback(() => void travel(undoStack, redoStack), [travel])
  /**
   * Forge's combat prompts want the defender (or the attacker to block) chosen first and the own creature
   * clicked second. Each click waits for Forge's answer, so the creature never lands on the old choice –
   * and a creature that already attacks or blocks the target is left alone (a click would take it back).
   */
  assignRef.current = (cardId: string, target: TargetRef) =>
    void serial(async () => {
      const s = session
      if (!s) return
      const want = target.kind === 'player' ? `player:${target.id}` : `card:${target.id}`
      const click = async (ref: TargetRef) => {
        const v = s.version
        if (ref.kind === 'card') s.selectCard(Number(ref.id))
        else {
          const key = builtRef.current?.keyOfPlayer(ref.id)
          if (key == null) return
          s.selectPlayer(key)
        }
        for (let i = 0; i < 40 && s.version === v; i++) await sleep(40)
      }
      const choose = async (ref: TargetRef, id: string) => {
        if (!builtRef.current?.state.remote?.prompt?.highlighted.includes(id)) {
          await click(ref)
          for (let i = 0; i < 30 && !builtRef.current?.state.remote?.prompt?.highlighted.includes(id); i++) await sleep(50)
        }
        await click({ kind: 'card', id: cardId })
      }
      const st = builtRef.current?.state
      if (!st) return
      const combat = st.combat
      if (st.step === 'declareBlockers') {
        const blocks = (combat?.blockers ?? []).filter((x) => x.blockerId === cardId)
        if (blocks.some((x) => `card:${x.attackerId}` === want)) return
        // blocking another attacker: take that block back first
        for (const x of blocks) await choose({ kind: 'card', id: x.attackerId }, `card:${x.attackerId}`)
        await choose(target, want)
        return
      }
      const attack = combat?.attackers.find((a) => a.cardId === cardId)
      if (attack && (attack.target.kind === 'player' ? `player:${attack.target.id}` : `card:${attack.target.id}`) === want) return
      await choose(target, want)
    })
  playRef.current = (cardId: string, target?: TargetRef) =>
    void serial(async () => {
      setSkip(null)
      const undoable = await snapshot()
      lastPlay.current = { cardId, target, undoable, announced: false }
      dropTarget.current = target ? { ref: target, until: Date.now() + 20_000 } : null
      session?.selectCard(Number(cardId))
    })
  /** take the last play back and play it again, this time choosing the mana by hand */
  repayRef.current = () => {
    const lp = lastPlay.current
    if (!lp?.undoable) return
    const before = builtRef.current?.state
    const name = before ? cardName(before, lp.cardId) : ''
    const zone = before?.cards[lp.cardId]?.zone
    const targetName = before && lp.target?.kind === 'card' ? cardName(before, lp.target.id) : ''
    manualPay.current = 'armed'
    void travel(undoStack, redoStack).then(async () => {
      redoStack.current = []
      syncHistory()
      // the rebuilt board has new card ids: find the card again by name where it was
      for (let i = 0; i < 40; i++) {
        await new Promise((r) => setTimeout(r, 150))
        const st = builtRef.current?.state
        const me = st?.players.find((p) => p.isHuman)
        if (!st || !me || !session?.prompt?.priority || st.cards[lp.cardId]) continue
        const id = [...(zone === 'command' ? me.command : me.hand), ...st.battlefield].find((x) => cardName(st, x) === name)
        const tid = targetName ? st.battlefield.find((x) => cardName(st, x) === targetName) : undefined
        if (id) return playRef.current(id, lp.target?.kind === 'card' ? (tid ? { kind: 'card', id: tid } : undefined) : lp.target)
      }
      manualPay.current = null
      toast.info(`${name} liegt wieder auf der Hand – spiel ihn noch einmal und wähle das Mana selbst.`)
    })
  }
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
          if (action.until === 'nextStep') {
            s.ok()
            return true
          }
          {
            const me = b.state.players.find((pl) => pl.isHuman)?.id
            setSkip({ until: action.until, turn: b.state.turn, ignore: me ? threatTo(b.state, me) : null })
          }
          // pass right away; the skip effect keeps passing at every further priority
          if (s.prompt?.priority && s.prompt.ok.enabled && !s.prompt.paying) {
            skippedAt.current = s.version
            s.ok()
          }
          return true
        case 'playLand':
        case 'cast':
        case 'activate':
          setSkip(null)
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
