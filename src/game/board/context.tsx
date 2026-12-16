/**
 * Board interaction state shared by all board components: who am I, what can I do,
 * targeting mode, attack/block drafts, menus. Keeps components dumb.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import type {
  CardId, Decision, GameAction, GameState, PlayOption, PlayableMap, PlayerId, PlayerState, TargetRef, TargetRequirement, ZoneName,
} from '@/engine/types'
import { toast } from '@/components/ui/toast'
import type { CombatPreview } from '@/engine'
import { blockOptionsOf, attackTargetsOf, cardName, combatPreviewOf, playableOf, refId } from '../engineSafe'
import type { RemoteControls } from '@/forge/useForgeController'

export interface Targeting {
  source:
    | { type: 'cast' | 'activate'; cardId: CardId; option: PlayOption; xValue?: number }
    | { type: 'decision'; decisionId: string; sourceCardId?: CardId }
  requirements: TargetRequirement[]
  chosen: TargetRef[][]
  index: number
}

export interface MenuRequest {
  cardId?: CardId
  playerId?: PlayerId
  zone?: { zone: ZoneName; playerId: PlayerId }
  x: number
  y: number
}

export interface BoardMetrics {
  isMobile: boolean
  isCompact: boolean
  width: number
  height: number
}

interface BoardCtxValue {
  state: GameState
  meId: PlayerId
  me: PlayerState
  myTurn: boolean
  /** human holds priority (no decision pending) */
  hasPriority: boolean
  /** decision for me, if any */
  myDecision: Decision | null
  playable: PlayableMap
  dispatch: (a: GameAction, opts?: { undoable?: boolean; silent?: boolean }) => boolean
  /** remote rules engine (Forge): clicks go straight to it */
  remote: RemoteControls | null
  metrics: BoardMetrics
  // targeting
  targeting: Targeting | null
  legalTargetIds: Set<string>
  chosenTargetIds: Set<string>
  chooseTarget: (ref: TargetRef) => void
  confirmTargets: () => void
  cancelTargeting: () => void
  // combat drafts
  attackDraft: { cardId: CardId; target: TargetRef }[]
  toggleAttack: (cardId: CardId, target?: TargetRef) => void
  attackAll: (target?: TargetRef) => void
  clearAttacks: () => void
  blockDraft: { blockerId: CardId; attackerId: CardId }[]
  toggleBlock: (blockerId: CardId, attackerId?: CardId) => void
  blockSelect: CardId | null
  setBlockSelect: (id: CardId | null) => void
  /** what the combat damage would do right now (drafts included) */
  combatPreview: CombatPreview | null
  // plays
  startPlay: (cardId: CardId, option: PlayOption, preTarget?: TargetRef) => void
  /** default action for a click on a card; returns true if something happened */
  clickCard: (cardId: CardId, e?: { clientX: number; clientY: number; pointerType?: string }) => boolean
  // ui
  selected: CardId | null
  setSelected: (id: CardId | null) => void
  menu: MenuRequest | null
  openMenu: (m: MenuRequest) => void
  closeMenu: () => void
  zoneView: { zone: ZoneName; playerId: PlayerId } | null
  setZoneView: (z: { zone: ZoneName; playerId: PlayerId } | null) => void
  xPrompt: { cardId: CardId; option: PlayOption; preTarget?: TargetRef; max: number } | null
  resolveX: (x: number | null) => void
  focusOpponent: PlayerId | null
  setFocusOpponent: (id: PlayerId) => void
}

// kept on globalThis so the context identity survives dev hot-reloads of this module
const g = globalThis as unknown as { __mfBoardCtx?: React.Context<BoardCtxValue | null> }
const Ctx = (g.__mfBoardCtx ??= createContext<BoardCtxValue | null>(null))

export function useBoard() {
  const v = useContext(Ctx)
  if (!v) throw new Error('BoardProvider missing')
  return v
}

export function BoardProvider({
  state,
  dispatch,
  metrics,
  remote = null,
  children,
}: {
  state: GameState
  dispatch: BoardCtxValue['dispatch']
  metrics: BoardMetrics
  remote?: RemoteControls | null
  children: ReactNode
}) {
  const me = state.players.find((p) => p.isHuman) ?? state.players[0]
  const meId = me.id
  const myDecision = state.pending && state.pending.playerId === meId ? state.pending : null
  const hasPriority = !state.finished && !state.pending && state.priorityPlayerId === meId
  const myTurn = state.activePlayerId === meId

  const playable = useMemo(() => (hasPriority ? playableOf(state, meId) : {}), [state, meId, hasPriority])

  const [targeting, setTargeting] = useState<Targeting | null>(null)
  const [attackDraft, setAttackDraft] = useState<{ cardId: CardId; target: TargetRef }[]>([])
  const [blockDraft, setBlockDraft] = useState<{ blockerId: CardId; attackerId: CardId }[]>([])
  const [blockSelect, setBlockSelect] = useState<CardId | null>(null)
  const [selected, setSelected] = useState<CardId | null>(null)
  const [menu, setMenu] = useState<MenuRequest | null>(null)
  const [zoneView, setZoneView] = useState<{ zone: ZoneName; playerId: PlayerId } | null>(null)
  const [xPrompt, setXPrompt] = useState<BoardCtxValue['xPrompt']>(null)
  const [focusOpponent, setFocusOpponent] = useState<PlayerId | null>(null)

  // reset drafts when the decision changes
  const decisionId = myDecision?.id
  useEffect(() => {
    if (myDecision?.kind === 'declareAttackers') setAttackDraft(state.combat?.attackers ?? [])
    else setAttackDraft([])
    if (myDecision?.kind === 'declareBlockers') setBlockDraft((state.combat?.blockers ?? []).filter((b) => state.cards[b.blockerId]?.controller === meId))
    else setBlockDraft([])
    setBlockSelect(null)
    if (myDecision?.kind === 'chooseTargets') {
      setTargeting({
        source: { type: 'decision', decisionId: myDecision.id, sourceCardId: myDecision.sourceCardId },
        requirements: myDecision.requirements,
        chosen: myDecision.requirements.map(() => []),
        index: 0,
      })
    } else if (targeting?.source.type === 'decision') setTargeting(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [decisionId])

  // a cast/activate targeting session ends if I lose priority
  useEffect(() => {
    if (!hasPriority && targeting && targeting.source.type !== 'decision') setTargeting(null)
  }, [hasPriority, targeting])

  const remotePrompt = remote ? state.remote?.prompt ?? null : null
  const combatPreview = useMemo(
    () =>
      combatPreviewOf(
        state,
        meId,
        myDecision?.kind === 'declareAttackers' ? attackDraft : null,
        myDecision?.kind === 'declareBlockers' ? blockDraft : null,
      ),
    [state, meId, myDecision?.kind, attackDraft, blockDraft],
  )

  const legalTargetIds = useMemo(() => {
    if (!targeting) return new Set<string>(remotePrompt?.selectable ?? [])
    const req = targeting.requirements[targeting.index]
    return new Set((req?.legal ?? []).map(refId))
  }, [targeting, remotePrompt])
  const chosenTargetIds = useMemo(
    () => (targeting ? new Set(targeting.chosen.flat().map(refId)) : new Set<string>(remotePrompt?.highlighted ?? [])),
    [targeting, remotePrompt],
  )

  const finalize = useCallback(
    (t: Targeting) => {
      const targets = t.chosen.flat()
      setTargeting(null)
      if (t.source.type === 'decision') {
        dispatch({ type: 'answer', playerId: meId, decisionId: t.source.decisionId, answer: { kind: 'targets', targets } })
        return
      }
      const { cardId, option, xValue } = t.source
      if (t.source.type === 'cast') {
        dispatch({ type: 'cast', playerId: meId, cardId, targets, xValue, alternative: option.alternative, face: option.face })
      } else {
        dispatch({ type: 'activate', playerId: meId, cardId, abilityIndex: option.abilityIndex ?? 0, targets, xValue })
      }
    },
    [dispatch, meId],
  )

  const advance = useCallback(
    (t: Targeting): Targeting | null => {
      let idx = t.index
      while (idx < t.requirements.length && t.chosen[idx].length >= t.requirements[idx].max) idx++
      // skip requirements without any legal target if optional
      while (idx < t.requirements.length && t.requirements[idx].legal.length === 0 && t.requirements[idx].min === 0) idx++
      if (idx >= t.requirements.length) {
        finalize(t)
        return null
      }
      return { ...t, index: idx }
    },
    [finalize],
  )

  const chooseTarget = useCallback(
    (ref: TargetRef) => {
      if (!targeting) {
        if (remote && legalTargetIds.has(refId(ref))) remote.select(ref)
        return
      }
      const key = refId(ref)
      const req = targeting.requirements[targeting.index]
      if (!req || !req.legal.some((l) => refId(l) === key)) return
      const cur = targeting.chosen[targeting.index]
      const has = cur.some((r) => refId(r) === key)
      const nextCur = has ? cur.filter((r) => refId(r) !== key) : [...cur, ref].slice(-req.max)
      const chosen = targeting.chosen.map((c, i) => (i === targeting.index ? nextCur : c))
      const next = { ...targeting, chosen }
      if (!has && nextCur.length >= req.max) setTargeting(advance(next))
      else setTargeting(next)
    },
    [targeting, advance, remote, legalTargetIds],
  )

  const confirmTargets = useCallback(() => {
    if (!targeting) return
    const req = targeting.requirements[targeting.index]
    if (targeting.chosen[targeting.index].length < (req?.min ?? 0)) {
      toast.info(`Wähle mindestens ${req.min} Ziel${req.min > 1 ? 'e' : ''}`)
      return
    }
    const next = { ...targeting, index: targeting.index + 1 }
    if (next.index >= next.requirements.length) finalize(next)
    else setTargeting(advance(next))
  }, [targeting, advance, finalize])

  const cancelTargeting = useCallback(() => {
    if (targeting?.source.type === 'decision') {
      toast.info('Bitte wähle ein Ziel, um fortzufahren')
      return
    }
    setTargeting(null)
  }, [targeting])

  const runPlay = useCallback(
    (cardId: CardId, option: PlayOption, preTarget: TargetRef | undefined, xValue: number | undefined) => {
      const reqs = option.requirements ?? []
      const needsTargets = reqs.some((r) => r.legal.length > 0 || r.min > 0)
      if (!needsTargets) {
        if (option.kind === 'cast') dispatch({ type: 'cast', playerId: meId, cardId, xValue, alternative: option.alternative, face: option.face })
        else dispatch({ type: 'activate', playerId: meId, cardId, abilityIndex: option.abilityIndex ?? 0, xValue })
        return
      }
      const chosen = reqs.map(() => [] as TargetRef[])
      if (preTarget && reqs[0]?.legal.some((l) => refId(l) === refId(preTarget))) chosen[0] = [preTarget]
      const t: Targeting = { source: { type: option.kind === 'cast' ? 'cast' : 'activate', cardId, option, xValue }, requirements: reqs, chosen, index: 0 }
      const adv = advance(t)
      if (adv) {
        setTargeting(adv)
        if (metrics.isMobile) toast.info(adv.requirements[adv.index].prompt || 'Wähle ein Ziel')
      }
    },
    [dispatch, meId, advance, metrics.isMobile],
  )

  const startPlay = useCallback(
    (cardId: CardId, option: PlayOption, preTarget?: TargetRef) => {
      setSelected(null)
      setMenu(null)
      if (remote) {
        // Forge asks for modes, targets, X and costs itself
        remote.select({ kind: 'card', id: cardId })
        return
      }
      if (option.kind === 'land') {
        dispatch({ type: 'playLand', playerId: meId, cardId, face: option.face })
        return
      }
      if (option.kind === 'mana') {
        dispatch({ type: 'tapForMana', playerId: meId, cardId }, { undoable: true })
        return
      }
      if (/\{X\}/.test(option.cost ?? '')) {
        const p = state.players.find((x) => x.id === meId)
        const pool = p ? Object.values(p.manaPool).reduce((a, b) => a + b, 0) : 0
        const sources = state.battlefield.filter((id) => state.cards[id].controller === meId && !state.cards[id].tapped).length
        setXPrompt({ cardId, option, preTarget, max: Math.max(1, pool + sources) })
        return
      }
      runPlay(cardId, option, preTarget, undefined)
    },
    [dispatch, meId, runPlay, state, remote],
  )

  const resolveX = useCallback(
    (x: number | null) => {
      const p = xPrompt
      setXPrompt(null)
      if (!p || x == null) return
      runPlay(p.cardId, p.option, p.preTarget, x)
    },
    [xPrompt, runPlay],
  )

  const defaultTarget = useCallback(
    (cardId: CardId): TargetRef | undefined => {
      const opts = attackTargetsOf(state, cardId)
      if (focusOpponent) {
        const f = opts.find((o) => o.kind === 'player' && o.id === focusOpponent)
        if (f) return f
      }
      // next opponent in turn order
      const order = state.players.map((p) => p.id)
      const myIdx = order.indexOf(meId)
      for (let i = 1; i < order.length; i++) {
        const pid = order[(myIdx + i) % order.length]
        const f = opts.find((o) => o.kind === 'player' && o.id === pid)
        if (f) return f
      }
      return opts[0]
    },
    [state, meId, focusOpponent],
  )

  const toggleAttack = useCallback(
    (cardId: CardId, target?: TargetRef) => {
      if (myDecision?.kind !== 'declareAttackers' || !myDecision.candidates.includes(cardId)) return
      setAttackDraft((d) => {
        const cur = d.find((a) => a.cardId === cardId)
        if (cur && (!target || refId(cur.target) === refId(target))) return d.filter((a) => a.cardId !== cardId)
        const t = target ?? defaultTarget(cardId)
        if (!t) return d
        return [...d.filter((a) => a.cardId !== cardId), { cardId, target: t }]
      })
    },
    [myDecision, defaultTarget],
  )

  const attackAll = useCallback(
    (target?: TargetRef) => {
      if (myDecision?.kind !== 'declareAttackers') return
      setAttackDraft((d) => {
        const out = [...d]
        for (const id of myDecision.candidates) {
          if (out.some((a) => a.cardId === id)) continue
          const legal = attackTargetsOf(state, id)
          const t = target && legal.some((l) => refId(l) === refId(target)) ? target : defaultTarget(id)
          if (t) out.push({ cardId: id, target: t })
        }
        return out
      })
    },
    [myDecision, state, defaultTarget],
  )

  const toggleBlock = useCallback(
    (blockerId: CardId, attackerId?: CardId) => {
      if (myDecision?.kind !== 'declareBlockers' || !myDecision.candidates.includes(blockerId)) return
      const options = blockOptionsOf(state, blockerId)
      setBlockDraft((d) => {
        const cur = d.find((b) => b.blockerId === blockerId)
        if (cur && (!attackerId || cur.attackerId === attackerId)) return d.filter((b) => b.blockerId !== blockerId)
        const a = attackerId ?? (options.length === 1 ? options[0] : undefined)
        if (!a || !options.includes(a)) return d
        return [...d.filter((b) => b.blockerId !== blockerId), { blockerId, attackerId: a }]
      })
    },
    [myDecision, state],
  )

  const clickCard = useCallback(
    (cardId: CardId, e?: { clientX: number; clientY: number; pointerType?: string }) => {
      const card = state.cards[cardId]
      if (!card) return false
      const ref: TargetRef = { kind: 'card', id: cardId }
      if (remote) {
        const touchHand = e?.pointerType && e.pointerType !== 'mouse' && card.zone === 'hand'
        if (legalTargetIds.has(refId(ref))) {
          remote.select(ref)
          return true
        }
        // paying a cost: tap own permanents for mana by clicking them
        if (remotePrompt?.paying && card.zone === 'battlefield' && card.controller === meId && !card.tapped) {
          remote.select(ref)
          return true
        }
        if (hasPriority && playable[cardId]?.length) {
          if (touchHand) setSelected((s) => (s === cardId ? null : cardId))
          else remote.select(ref)
          return true
        }
        if (card.zone === 'battlefield' && e && e.pointerType && e.pointerType !== 'mouse') {
          setMenu({ cardId, x: e.clientX, y: e.clientY })
          return true
        }
        return false
      }
      if (targeting) {
        if (legalTargetIds.has(refId(ref))) {
          chooseTarget(ref)
          return true
        }
        return false
      }
      if (myDecision?.kind === 'declareAttackers') {
        if (myDecision.candidates.includes(cardId)) {
          toggleAttack(cardId)
          return true
        }
        const atk = attackDraft.length
        void atk
        return false
      }
      if (myDecision?.kind === 'declareBlockers') {
        if (myDecision.candidates.includes(cardId)) {
          const opts = blockOptionsOf(state, cardId)
          const cur = blockDraft.find((b) => b.blockerId === cardId)
          if (cur) toggleBlock(cardId)
          else if (opts.length === 1) toggleBlock(cardId, opts[0])
          else if (opts.length > 1) {
            setBlockSelect(cardId)
            toast.info(`Wähle den Angreifer, den ${cardName(state, cardId)} blocken soll`)
          }
          return true
        }
        if (blockSelect && myDecision.attackers.includes(cardId)) {
          toggleBlock(blockSelect, cardId)
          setBlockSelect(null)
          return true
        }
        return false
      }
      const opts = (playable[cardId] ?? []).filter((o) => o.kind !== 'mana')
      const touch = e?.pointerType && e.pointerType !== 'mouse'
      if (card.controller === meId || card.owner === meId) {
        if (card.zone === 'hand' || card.zone === 'command' || card.zone === 'graveyard' || card.zone === 'exile') {
          if (touch && card.zone === 'hand') {
            setSelected((s) => (s === cardId ? null : cardId))
            return true
          }
          if (opts.length === 1) {
            startPlay(cardId, opts[0])
            return true
          }
          if (opts.length > 1 && e) {
            setMenu({ cardId, x: e.clientX, y: e.clientY })
            return true
          }
          return false
        }
        if (card.zone === 'battlefield') {
          if (touch || opts.length > 0) {
            if (e) setMenu({ cardId, x: e.clientX, y: e.clientY })
            return true
          }
          return false
        }
      }
      return false
    },
    [state, targeting, legalTargetIds, chooseTarget, myDecision, toggleAttack, attackDraft, blockDraft, toggleBlock, blockSelect, playable, meId, startPlay, remote, remotePrompt, hasPriority],
  )

  const value: BoardCtxValue = {
    state,
    meId,
    me,
    myTurn,
    hasPriority,
    myDecision,
    playable,
    dispatch,
    remote,
    metrics,
    targeting,
    legalTargetIds,
    chosenTargetIds,
    chooseTarget,
    confirmTargets,
    cancelTargeting,
    attackDraft,
    toggleAttack,
    attackAll,
    clearAttacks: () => setAttackDraft([]),
    blockDraft,
    toggleBlock,
    blockSelect,
    setBlockSelect,
    combatPreview,
    startPlay,
    clickCard,
    selected,
    setSelected,
    menu,
    openMenu: setMenu,
    closeMenu: () => setMenu(null),
    zoneView,
    setZoneView,
    xPrompt,
    resolveX,
    focusOpponent,
    setFocusOpponent,
  }
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}
