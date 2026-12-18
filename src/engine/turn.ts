/**
 * Turn structure, priority, the automatic `unit` used by `step()`, decision routing and the
 * human auto-pass logic.
 */
import type { CardId, Decision, DecisionAnswer, GameState, PlayerId, Step } from './types'
import { STEP_LABEL, STEP_ORDER } from './types'
import type { Resolution } from './internal'
import { alivePlayers, cardName, emitUi, internal, log, nextAlive, nextId, player, playerName, shuffleInPlace } from './util'
import { drawCards, eliminate, moveCard, setTapped } from './core'
import { emptyManaPools } from './mana'
import { hasKeyword } from './views'
import { threatTo } from './threat'
import { fireEvent, FORGE_PHASE } from './triggers'
import { checkSBA, sbaPending } from './sba'
import { activateAbility, castSpell, continuePendingPlay, flushTriggers, isMainPhase, playLand, resolveTop } from './play'
import { answerResolution, runResolution } from './effects'
import {
  attackCandidates, attackersAgainst, blockCandidates, clearCombat, combatDamage, combatHasFirstStrike, commitAttackers, commitBlockers, defendingPlayers, finishBlocks,
} from './combat'
import { aiAnswer, aiAttackers, aiBlockers, aiBottom, aiDiscard, aiMulligan, aiPriorityAction } from './ai'
import { getPlayable } from './playable'

export interface UnitResult {
  changed: boolean
  delay: number
}

const NO: UnitResult = { changed: false, delay: 0 }
const SILENT: UnitResult = { changed: true, delay: 0 }
const visible = (ms: number): UnitResult => ({ changed: true, delay: ms })

interface TurnDecision {
  id: string
  kind: 'mulligan' | 'mulliganBottom' | 'attackers' | 'blockers' | 'cleanup'
  playerId: PlayerId
  count?: number
}

function td(s: GameState): TurnDecision | undefined {
  return (internal(s) as unknown as { turnDecision?: TurnDecision }).turnDecision
}
function setTd(s: GameState, v: TurnDecision | undefined) {
  ;(internal(s) as unknown as { turnDecision?: TurnDecision }).turnDecision = v
}

function ask(s: GameState, kind: TurnDecision['kind'], d: Omit<Decision, 'id'>, count?: number): void {
  const id = nextId(s, 'd')
  s.pending = { ...d, id } as Decision
  setTd(s, { id, kind, playerId: d.playerId, count })
}

// ------------------------------------------------------------------ mulligan

function bottomCount(s: GameState, pid: PlayerId): number {
  const p = player(s, pid)
  return Math.max(0, p.mulligans - (s.rules.freeFirstMulligan ? 1 : 0))
}

function applyMulligan(s: GameState, pid: PlayerId, keep: boolean): void {
  const p = player(s, pid)
  const ii = internal(s)
  if (!keep && p.mulligans < 6) {
    p.mulligans++
    for (const id of [...p.hand]) moveCard(s, id, 'library', { silent: true, position: 'bottom' })
    shuffleInPlace(s, p.library)
    drawCards(s, pid, 7)
    log(s, `${p.name} nimmt einen Mulligan (${p.mulligans}.).`, 'info', pid)
    return
  }
  p.hasKept = true
  const n = bottomCount(s, pid)
  if (n > 0) {
    if (p.isHuman) {
      ask(s, 'mulliganBottom', { kind: 'mulliganBottom', playerId: pid, prompt: `Lege ${n} Karte${n === 1 ? '' : 'n'} unter deine Bibliothek.`, count: n } as Omit<Decision, 'id'>, n)
      return
    }
    putBottom(s, pid, aiBottom(s, pid, n))
  }
  log(s, `${p.name} behält ${p.hand.length} Karten.`, 'info', pid)
  ii.mulliganQueue = ii.mulliganQueue.filter((x) => x !== pid)
}

function putBottom(s: GameState, pid: PlayerId, ids: CardId[]): void {
  const p = player(s, pid)
  const n = bottomCount(s, pid)
  const chosen = ids.filter((id) => p.hand.includes(id)).slice(0, n)
  for (const id of p.hand) if (chosen.length < n && !chosen.includes(id)) chosen.push(id)
  for (const id of chosen) moveCard(s, id, 'library', { position: 'bottom', silent: true })
}

function startPlaying(s: GameState): void {
  const ii = internal(s)
  ii.phase = 'playing'
  ii.stepStarted = false
  s.turn = 1
  s.step = 'untap'
  s.priorityPlayerId = null
  s.passed = []
  for (const p of s.players) s.stats[p.id]?.lifeHistory.push({ turn: 1, life: p.life })
  log(s, `Die Partie beginnt – ${playerName(s, s.activePlayerId)} ist am Zug.`, 'turn', s.activePlayerId)
  emitUi(s, { kind: 'turn', playerId: s.activePlayerId, turn: s.turn })
}

function mulliganUnit(s: GameState): UnitResult {
  const ii = internal(s)
  const queue = ii.mulliganQueue.filter((pid) => !player(s, pid).eliminated)
  ii.mulliganQueue = queue
  if (!queue.length) {
    startPlaying(s)
    return visible(300)
  }
  const pid = queue[0]
  const p = player(s, pid)
  if (p.isHuman) {
    ask(s, 'mulligan', { kind: 'mulligan', playerId: pid, prompt: p.mulligans ? `Hand behalten? (bereits ${p.mulligans} Mulligan${p.mulligans === 1 ? '' : 's'})` : 'Starthand behalten?', mulligansTaken: p.mulligans } as Omit<Decision, 'id'>)
    return SILENT
  }
  applyMulligan(s, pid, aiMulligan(s, pid))
  return SILENT
}

// ------------------------------------------------------------------ steps

function phaseEvent(s: GameState) {
  const ph = FORGE_PHASE[s.step]
  if (ph) fireEvent(s, { mode: 'Phase', phase: ph, playerId: s.activePlayerId })
}

function beginStep(s: GameState, ro: GameState = s): UnitResult {
  const ii = internal(s)
  const ap = s.activePlayerId
  emitUi(s, { kind: 'step', step: s.step })
  switch (s.step) {
    case 'untap': {
      ii.lastTurnOf[ap] = s.turn
      for (const id of s.battlefield) {
        const c = s.cards[id]
        c.abilityUses = undefined
        if (c.controller !== ap) continue
        c.summoningSick = false
        c.activatedThisTurn = false
        if (c.tapped && !hasKeyword(s, id, 'nountap')) setTapped(s, id, false)
      }
      for (const id of s.battlefield) {
        const c = s.cards[id]
        if (c.modifiers.length) c.modifiers = c.modifiers.filter((m) => !(m.until === 'nextTurn' && (!m.sourceId || s.cards[m.sourceId]?.controller === ap || s.cards[m.sourceId]?.owner === ap)))
      }
      return SILENT
    }
    case 'draw': {
      const skip = s.turn === 1 && s.players.length === 2
      if (!skip) drawCards(s, ap, 1)
      phaseEvent(s)
      return SILENT
    }
    case 'declareAttackers': {
      const cands = attackCandidates(ro)
      if (!cands.length) {
        s.combat = { attackers: [], blockers: [], blocksDeclared: [] }
        return SILENT
      }
      const p = player(s, ap)
      if (p.isHuman) {
        if (s.passUntil && s.passUntil.playerId === ap && s.passUntil.until !== 'nextStep') {
          s.combat = { attackers: [], blockers: [], blocksDeclared: [] }
          return SILENT
        }
        s.combat = { attackers: [], blockers: [], blocksDeclared: [] }
        ask(s, 'attackers', { kind: 'declareAttackers', playerId: ap, prompt: 'Angreifer wählen (ziehe Kreaturen auf einen Gegner).', candidates: cands } as Omit<Decision, 'id'>)
        return SILENT
      }
      const list = aiAttackers(ro, ap)
      commitAttackers(s, list, ro)
      return list.length ? visible(650) : SILENT
    }
    case 'declareBlockers': {
      ii.blockQueue = defendingPlayers(s)
      return SILENT
    }
    case 'firstStrikeDamage':
      combatDamage(s, true)
      return visible(500)
    case 'combatDamage':
      combatDamage(s, false)
      return visible(550)
    case 'cleanup': {
      cleanupTurnActions(s)
      const p = player(s, ap)
      const excess = p.hand.length - 7
      if (excess > 0) {
        if (p.isHuman) {
          ask(s, 'cleanup', { kind: 'chooseCards', playerId: ap, prompt: `Handkartenlimit: wirf ${excess} Karte${excess === 1 ? '' : 'n'} ab.`, cardIds: [...p.hand], min: excess, max: excess, zone: 'hand', purpose: 'discard' } as Omit<Decision, 'id'>, excess)
        } else {
          for (const id of aiDiscard(s, ap, excess)) moveCard(s, id, 'graveyard', { cause: 'discard' })
          log(s, `${p.name} wirft ${excess} Karte${excess === 1 ? '' : 'n'} ab (Handkartenlimit).`, 'zone', ap)
        }
      }
      return SILENT
    }
    default:
      phaseEvent(s)
      return SILENT
  }
}

function cleanupTurnActions(s: GameState): void {
  const ii = internal(s)
  for (const id of s.battlefield) {
    const c = s.cards[id]
    c.damage = 0
    c.damagedByDeathtouch = false
    if (c.modifiers.length) c.modifiers = c.modifiers.filter((m) => m.until !== 'eot')
  }
  for (const { cardId, owner } of ii.controlUntilEot) {
    const c = s.cards[cardId]
    if (c && c.zone === 'battlefield') c.controller = owner
  }
  ii.controlUntilEot = []
}

function stepHasPriority(s: GameState): boolean {
  switch (s.step) {
    case 'untap':
      return false
    case 'cleanup':
      return s.stack.length > 0
    case 'declareAttackers':
    case 'declareBlockers':
    case 'combatDamage':
    case 'endCombat':
      return !!s.combat?.attackers.length
    case 'firstStrikeDamage':
      return !!s.combat?.firstStrikeDone
    default:
      return true
  }
}

function newTurn(s: GameState): void {
  const ii = internal(s)
  clearCombat(s)
  s.activePlayerId = nextAlive(s, s.activePlayerId)
  s.turn++
  s.step = 'untap'
  ii.spellsThisTurn = {}
  ii.drawsThisTurn = {}
  ii.aiActionsThisTurn = {}
  for (const p of s.players) p.landsPlayedThisTurn = 0
  if (s.passUntil) {
    if (s.passUntil.until === 'endOfTurn' || (s.passUntil.until === 'myTurn' && s.activePlayerId === s.passUntil.playerId)) s.passUntil = undefined
  }
  const ap = player(s, s.activePlayerId)
  for (const p of s.players) if (!p.eliminated) s.stats[p.id]?.lifeHistory.push({ turn: s.turn, life: p.life })
  log(s, `Zug ${s.turn}: ${ap.name}`, 'turn', ap.id)
  emitUi(s, { kind: 'turn', playerId: ap.id, turn: s.turn })
}

export function advanceStep(s: GameState): void {
  const ii = internal(s)
  emptyManaPools(s)
  ii.stepStarted = false
  ii.windowActions = 0
  s.priorityPlayerId = null
  s.passed = []
  if (s.passUntil?.until === 'nextStep') s.passUntil = undefined
  let next: Step | null = null
  switch (s.step) {
    case 'declareAttackers':
      if (!s.combat || !s.combat.attackers.length) {
        clearCombat(s)
        next = 'main2'
      } else next = 'declareBlockers'
      break
    case 'declareBlockers':
      next = combatHasFirstStrike(s) ? 'firstStrikeDamage' : 'combatDamage'
      break
    case 'endCombat':
      clearCombat(s)
      next = 'main2'
      break
    case 'cleanup':
      newTurn(s)
      return
    default: {
      const i = STEP_ORDER.indexOf(s.step)
      next = STEP_ORDER[i + 1] ?? 'cleanup'
    }
  }
  s.step = next
}

// ------------------------------------------------------------------ priority

export function passPriority(s: GameState, pid: PlayerId): void {
  if (!s.passed.includes(pid)) s.passed.push(pid)
  const alive = alivePlayers(s).map((p) => p.id)
  if (alive.every((id) => s.passed.includes(id))) {
    s.passed = []
    if (s.stack.length) {
      resolveTop(s)
      // the active player receives priority after a resolution
      s.priorityPlayerId = s.activePlayerId
      s.passed = []
    } else advanceStep(s)
    return
  }
  s.priorityPlayerId = nextAlive(s, pid)
}

/** Does the human have something to do at instant speed right now? */
function hasInstantOptions(s: GameState, pid: PlayerId): boolean {
  const map = getPlayable(s, pid)
  return Object.values(map).some((opts) => opts.some((o) => o.kind === 'cast' || o.kind === 'activate'))
}

/** A "pass until …" ends when something concerns the player; they decide again from here. */
function endPassUntilOnThreat(s: GameState, pid: PlayerId): void {
  const pu = s.passUntil
  if (!pu || pu.playerId !== pid) return
  const threat = threatTo(s, pid)
  // "until my turn": the end step of the player right before me is the last chance for instants
  const lastChance = pu.until === 'myTurn' && s.step === 'end' && !s.stack.length && nextAlive(s, s.activePlayerId) === pid && hasInstantOptions(s, pid)
  const why = threat && threat !== pu.ignore ? threat : lastChance ? 'Letzte Gelegenheit vor deinem Zug.' : null
  if (!why) return
  s.passUntil = undefined
  log(s, `Passen beendet: ${why}`, 'info', pid)
}

export function shouldAutoPass(s: GameState, pid: PlayerId): boolean {
  // "pass until …" is an explicit wish: it holds even with automatic passing turned off
  const pu = s.passUntil
  if (pu && pu.playerId === pid) {
    // stop passing as soon as something concerns the player (attack, a spell aimed at them, a board wipe)
    const why = threatTo(s, pid)
    return !why || why === pu.ignore
  }
  if (s.rules.stepByStep || !s.rules.autoPass) return false
  const top = s.stack[s.stack.length - 1]
  const mine = s.activePlayerId === pid
  if (top) {
    if (top.controller === pid) return true
    return !hasInstantOptions(s, pid)
  }
  if (mine && isMainPhase(s)) return false
  if (s.rules.humanStops.includes(s.step)) return false
  // useful default stops: opponent's end step and combat against me, if I could do something
  if (!mine && s.step === 'end' && hasInstantOptions(s, pid)) return false
  if (!mine && s.step === 'declareBlockers' && s.combat && attackersAgainst(s, pid).length && hasInstantOptions(s, pid)) return false
  return true
}

// ------------------------------------------------------------------ decisions

/** Route an answer to whoever asked. */
export function answerDecision(s: GameState, pid: PlayerId, decisionId: string, answer: DecisionAnswer): { error?: string } {
  const pending = s.pending
  if (!pending || pending.id !== decisionId) return { error: 'Diese Entscheidung ist nicht mehr aktuell.' }
  if (pending.playerId !== pid) return { error: 'Das ist nicht deine Entscheidung.' }
  const ii = internal(s)
  const t = td(s)
  if (t && t.id === decisionId) {
    switch (t.kind) {
      case 'mulligan': {
        s.pending = null
        setTd(s, undefined)
        applyMulligan(s, pid, answer.kind === 'mulligan' ? answer.keep : true)
        return {}
      }
      case 'mulliganBottom': {
        const ids = answer.kind === 'cards' ? answer.cardIds : []
        const n = t.count ?? 0
        if (ids.length !== n) return { error: `Bitte genau ${n} Karte${n === 1 ? '' : 'n'} wählen.` }
        s.pending = null
        setTd(s, undefined)
        putBottom(s, pid, ids)
        log(s, `${playerName(s, pid)} behält ${player(s, pid).hand.length} Karten.`, 'info', pid)
        ii.mulliganQueue = ii.mulliganQueue.filter((x) => x !== pid)
        return {}
      }
      case 'attackers': {
        const list = answer.kind === 'attackers' ? answer.attackers : []
        const err = commitAttackers(s, list)
        if (err) return { error: err }
        s.pending = null
        setTd(s, undefined)
        return {}
      }
      case 'blockers': {
        const blocks = answer.kind === 'blockers' ? answer.blocks : []
        if (s.combat) s.combat.blockers = s.combat.blockers.filter((b) => s.cards[b.blockerId]?.controller !== pid || s.combat!.blocksDeclared.includes(pid))
        const err = commitBlockers(s, pid, blocks)
        if (err) return { error: err }
        s.pending = null
        setTd(s, undefined)
        ii.blockQueue = ii.blockQueue.filter((x) => x !== pid)
        return {}
      }
      case 'cleanup': {
        const ids = answer.kind === 'cards' ? answer.cardIds.filter((id) => player(s, pid).hand.includes(id)) : []
        const n = t.count ?? 0
        if (ids.length !== n) return { error: `Bitte genau ${n} Karte${n === 1 ? '' : 'n'} abwerfen.` }
        s.pending = null
        setTd(s, undefined)
        for (const id of ids) moveCard(s, id, 'graveyard', { cause: 'discard' })
        log(s, `${playerName(s, pid)} wirft ab: ${ids.map((id) => cardName(s, id)).join(', ')}.`, 'zone', pid, ids)
        return {}
      }
    }
  }
  const r = s.resolving as Resolution | undefined
  if (r && r.waiting === decisionId) {
    answerResolution(s, decisionId, answer)
    return {}
  }
  if (ii.pendingPlay) {
    const res = continuePendingPlay(s, pid, answer)
    return res.error ? { error: res.error } : {}
  }
  s.pending = null
  return {}
}

// ------------------------------------------------------------------ automatic unit

function blockUnit(s: GameState, ro: GameState = s): UnitResult {
  const ii = internal(s)
  const pid = ii.blockQueue[0]
  const p = player(s, pid)
  if (p.eliminated || !s.combat) {
    ii.blockQueue.shift()
    return SILENT
  }
  const cands = blockCandidates(ro, pid)
  if (!cands.length) {
    commitBlockers(s, pid, [], ro)
    ii.blockQueue.shift()
    return SILENT
  }
  if (p.isHuman) {
    ask(s, 'blockers', { kind: 'declareBlockers', playerId: pid, prompt: 'Blocker wählen (ziehe deine Kreaturen auf Angreifer).', candidates: cands, attackers: attackersAgainst(ro, pid) } as Omit<Decision, 'id'>)
    return SILENT
  }
  const blocks = aiBlockers(ro, pid)
  const err = commitBlockers(s, pid, blocks, ro)
  if (err) commitBlockers(s, pid, [])
  ii.blockQueue.shift()
  return blocks.length && !err ? visible(500) : SILENT
}

/**
 * One automatic unit of progress. `base` is the (frozen) state the draft was created from; read-only
 * questions (state-based actions needed? AI choice) are answered on it because characteristics are
 * cached for frozen states only.
 */
export function unit(s: GameState, base?: GameState): UnitResult {
  if (s.finished) return NO
  const ii = internal(s)
  const ro = base ?? s
  ii.units++
  if (s.pending) {
    const pl = s.players.find((p) => p.id === s.pending!.playerId)
    if (pl && pl.isHuman && !pl.eliminated) return NO
    const d = s.pending
    const ans = aiAnswer(s, d)
    const r = answerDecision(s, d.playerId, d.id, ans)
    if (r.error || s.pending?.id === d.id) {
      // AI produced an invalid answer – drop the decision to avoid a dead lock
      s.pending = null
      setTd(s, undefined)
      ii.pendingPlay = undefined
      if (ii.blockQueue[0] === d.playerId) ii.blockQueue.shift()
    }
    return SILENT
  }
  if (s.resolving) {
    const r = s.resolving as Resolution
    if (r.waiting) {
      r.answers[r.waiting] = { kind: 'yesNo', yes: false }
      r.waiting = undefined
    }
    runResolution(s)
    return SILENT
  }
  if (ii.pendingPlay) ii.pendingPlay = undefined
  if (ii.phase === 'mulligan') return mulliganUnit(s)
  if (player(s, s.activePlayerId).eliminated) {
    // the active player left the game: the rest of the turn is skipped
    s.stack = s.stack.filter((x) => !player(s, x.controller).eliminated)
    s.pending = null
    clearCombat(s)
    newTurn(s)
    ii.stepStarted = false
    s.priorityPlayerId = null
    s.passed = []
    return SILENT
  }
  if (!ii.stepStarted) {
    ii.stepStarted = true
    return beginStep(s, ro)
  }
  if (sbaPending(ro)) {
    checkSBA(s)
    return visible(250)
  }
  if (ii.lkiLeft.length) ii.lkiLeft = []
  if (ii.pendingTriggers.length) {
    flushTriggers(s)
    return SILENT
  }
  if (s.step === 'declareBlockers' && ii.blockQueue.length) return blockUnit(s, ro)
  if (s.step === 'declareBlockers' && s.combat && (ii as unknown as { blocksFinished?: number }).blocksFinished !== s.turn) {
    ;(ii as unknown as { blocksFinished?: number }).blocksFinished = s.turn
    finishBlocks(s)
    return SILENT
  }
  if (!stepHasPriority(s)) {
    advanceStep(s)
    return SILENT
  }
  if (s.priorityPlayerId === null) {
    // decide in the next unit, on the frozen state (characteristics are cached there only)
    s.priorityPlayerId = s.activePlayerId
    s.passed = []
    return SILENT
  }
  const view = ro
  const pid = s.priorityPlayerId
  const pl = player(s, pid)
  if (pl.eliminated) {
    passPriority(s, pid)
    return SILENT
  }
  if (pl.isHuman) {
    endPassUntilOnThreat(s, pid)
    if (shouldAutoPass(view, pid)) {
      const hadStack = s.stack.length
      passPriority(s, pid)
      return hadStack && s.stack.length < hadStack ? visible(350) : SILENT
    }
    return NO
  }
  // AI with priority
  const act = aiPriorityAction(view, pid)
  if (!act) {
    const hadStack = s.stack.length
    passPriority(s, pid)
    return hadStack && s.stack.length < hadStack ? visible(400) : SILENT
  }
  let res: { error?: string } = {}
  if (act.type === 'playLand') res = playLand(s, pid, act.cardId, act.face)
  else if (act.type === 'cast') res = castSpell(s, pid, act.cardId, { targets: act.targets, xValue: act.xValue, modes: act.modes, alternative: act.alternative, face: act.face })
  else if (act.type === 'activate') res = activateAbility(s, pid, act.cardId, act.abilityIndex, { targets: act.targets, xValue: act.xValue })
  ii.windowActions++
  const per = (ii.aiActionsThisTurn ??= {})
  per[pid] = (per[pid] ?? 0) + 1
  if (res.error) {
    // could not do it after all → pass to avoid loops
    ii.pendingPlay = undefined
    const pend = s.pending as Decision | null
    if (pend && pend.playerId === pid) s.pending = null
    passPriority(s, pid)
    return SILENT
  }
  return visible(act.type === 'playLand' ? 450 : 750)
}

/** Bring the state to a resting point after an action (SBA, triggers, human auto-pass). */
export function settle(s: GameState): boolean {
  let any = false
  const ii = internal(s)
  for (let i = 0; i < 60; i++) {
    if (s.finished) break
    if (ii.phase !== 'playing') break
    if (s.pending || s.resolving) break
    if (checkSBA(s)) {
      any = true
      continue
    }
    if (ii.pendingTriggers.length) {
      flushTriggers(s)
      any = true
      continue
    }
    const pid = s.priorityPlayerId
    if (pid && ii.stepStarted) {
      const p = player(s, pid)
      if (p.isHuman && !p.eliminated) endPassUntilOnThreat(s, pid)
      if (p.isHuman && !p.eliminated && shouldAutoPass(s, pid)) {
        passPriority(s, pid)
        any = true
        continue
      }
    }
    break
  }
  return any
}

export { STEP_LABEL, eliminate }
