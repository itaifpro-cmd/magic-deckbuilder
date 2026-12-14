/**
 * Triggered abilities: matching game events against `T:` lines and queueing them.
 * Queued triggers are put onto the stack by the turn engine before a player receives priority.
 */
import type { CardId, GameState, PlayerId, TargetRef } from './types'
import type { PendingTrigger, TriggerEvent } from './internal'
import { defOf, internal, warnUnsupported } from './util'
import { scriptOf } from './scripts'
import { faceData, compare } from './views'
import { matchCard, matchPlayer, matchTarget, type FilterCtx } from './filters'
import { amountBase } from './amounts'

/** Forge phase names per engine step. */
export const FORGE_PHASE: Record<string, string> = {
  upkeep: 'Upkeep',
  draw: 'Draw',
  main1: 'Main1',
  beginCombat: 'BeginCombat',
  declareAttackers: 'Declare Attackers',
  declareBlockers: 'Declare Blockers',
  combatDamage: 'Combat Damage',
  endCombat: 'EndCombat',
  main2: 'Main2',
  end: 'End of Turn',
  cleanup: 'Cleanup',
}

const SUPPORTED_MODES = new Set([
  'ChangesZone', 'ChangesZoneAll', 'Phase', 'Attacks', 'AttackersDeclared', 'SpellCast', 'SpellCastOrCopy', 'Drawn', 'DamageDone',
  'DamageDoneOnce', 'LandPlayed', 'CounterAdded', 'CounterAddedOnce', 'Sacrificed', 'LifeGained', 'LifeLost', 'Discarded', 'Blocks',
  'AttackerBlocked', 'AttackerUnblocked', 'TokenCreated', 'Taps', 'Untaps', 'NewTurn', 'TurnBegin',
  'DamageAll', 'Cycled', 'SearchedLibrary', 'Proliferate', 'BecomesTarget', 'BecomesTargetOnce',
])

const zoneName = (z: string | undefined) => {
  if (!z) return ''
  if (z === 'none') return 'None'
  return z.charAt(0).toUpperCase() + z.slice(1)
}

function zoneMatches(list: string | undefined, zone: string | undefined): boolean {
  if (!list || list === 'Any') return true
  return list.split(',').map((x) => x.trim()).includes(zoneName(zone))
}

function relPlayer(spec: string | undefined, pid: PlayerId | undefined, ctrl: PlayerId, s: GameState, ctx: FilterCtx): boolean {
  if (!spec) return true
  if (!pid) return false
  if (spec === 'You') return pid === ctrl
  if (spec === 'Opponent' || spec === 'Player.Opponent') return pid !== ctrl
  if (spec === 'Player' || spec === 'Any') return true
  return matchPlayer(s, pid, spec, ctx)
}

function matches(s: GameState, sourceId: CardId, controller: PlayerId, t: Record<string, string>, e: TriggerEvent): boolean {
  const ctx: FilterCtx = { controller, sourceId, triggeredCardId: e.cardId, strict: true }
  const validCard = (f: string | undefined, id: CardId | undefined) => !f || (!!id && !!s.cards[id] && matchCard(s, id, f, ctx))
  switch (t.Mode) {
    case 'ChangesZone':
    case 'ChangesZoneAll':
      if (e.mode !== 'ChangesZone') return false
      if (!zoneMatches(t.Origin, e.from)) return false
      if (!zoneMatches(t.Destination, e.to)) return false
      if (t.ExcludedDestinations && zoneMatches(t.ExcludedDestinations, e.to)) return false
      return validCard(t.ValidCard ?? t.ValidCards, e.cardId)
    case 'Phase': {
      if (e.mode !== 'Phase') return false
      const phases = (t.Phase ?? '').split(',').map((x) => x.trim())
      if (!phases.includes(e.phase ?? '')) return false
      return relPlayer(t.ValidPlayer, e.playerId, controller, s, ctx)
    }
    case 'NewTurn':
    case 'TurnBegin':
      return e.mode === 'NewTurn' && relPlayer(t.ValidPlayer, e.playerId, controller, s, ctx)
    case 'Attacks':
      if (e.mode !== 'Attacks') return false
      if (t.Attacked && e.defender && !attackedMatches(s, t.Attacked, e.defender, ctx)) return false
      // "attacks alone": it is the only attacking creature
      if (t.Alone === 'True' && (s.combat?.attackers.length ?? 0) !== 1) return false
      return validCard(t.ValidCard, e.cardId)
    case 'AttackersDeclared':
      return e.mode === 'AttackersDeclared' && relPlayer(t.AttackingPlayer ?? 'Player', e.playerId, controller, s, ctx) && attackersDeclaredHit(s, t, e, ctx) !== undefined
    case 'SpellCast':
    case 'SpellCastOrCopy':
      if (e.mode !== 'SpellCast') return false
      if (!relPlayer(t.ValidActivatingPlayer, e.activator, controller, s, ctx)) return false
      // "your second spell each turn" etc.
      if (t.ActivatorThisTurnCast && !compare(e.castNumber ?? 1, t.ActivatorThisTurnCast)) return false
      // "a spell that targets CARDNAME / a creature you control"
      if (t.TargetsValid && !(e.targets ?? []).some((x) => matchTarget(s, x, t.TargetsValid, ctx))) return false
      if (t.ValidSA && !spellAbilityMatches(t.ValidSA, e)) return false
      return validCard(t.ValidCard, e.cardId)
    case 'Drawn':
      if (e.mode !== 'Drawn') return false
      if (t.ValidPlayer && !relPlayer(t.ValidPlayer, e.playerId, controller, s, ctx)) return false
      // "whenever you draw your second card each turn"
      if (t.Number && Number(t.Number) !== (e.drawNumber ?? 1)) return false
      return validCard(t.ValidCard, e.cardId)
    case 'DamageAll':
    case 'DamageDoneOnce':
      return !!batchHit(s, t, e, validCard, ctx)
    case 'Cycled':
      return e.mode === 'Cycled' && validCard(t.ValidCard, e.cardId) && relPlayer(t.ValidPlayer, e.playerId, controller, s, ctx)
    case 'SearchedLibrary':
    case 'Proliferate':
      return e.mode === t.Mode && relPlayer(t.ValidPlayer, e.playerId, controller, s, ctx)
    case 'BecomesTarget':
    case 'BecomesTargetOnce': {
      if (e.mode !== 'BecomesTarget') return false
      if (t.SourceType === 'Spell' && !e.spell) return false
      if (t.ValidSource) {
        let f = t.ValidSource
        if (/^Spell/.test(f)) {
          if (!e.spell) return false
          f = f.replace(/^Spell/, 'Card')
        }
        if (!validCard(f, e.sourceId)) return false
      }
      if (e.cardId) return validCard(t.ValidTarget ?? 'Card', e.cardId)
      return !!t.ValidTarget && /^(You|Player|Opponent)/.test(t.ValidTarget) && relPlayer(t.ValidTarget, e.playerId, controller, s, ctx)
    }
    case 'DamageDone':
      if (e.mode !== 'DamageDone') return false
      if (t.CombatDamage === 'True' && !e.combat) return false
      if (t.CombatDamage === 'False' && e.combat) return false
      if (t.ValidSource && !validCard(t.ValidSource, e.sourceId)) return false
      if (t.ValidTarget && e.target && !matchTarget(s, e.target, t.ValidTarget, ctx)) return false
      return true
    case 'LandPlayed':
      return e.mode === 'LandPlayed' && validCard(t.ValidCard, e.cardId)
    case 'CounterAdded':
    case 'CounterAddedOnce':
      if (e.mode !== 'CounterAdded') return false
      if (t.CounterType && e.counter && t.CounterType !== e.counter && !(t.CounterType === 'P1P1' && e.counter === '+1/+1')) return false
      return validCard(t.ValidCard, e.cardId)
    case 'Sacrificed':
      if (e.mode !== 'Sacrificed') return false
      if (t.ValidPlayer && !relPlayer(t.ValidPlayer, e.cardId && s.cards[e.cardId] ? s.cards[e.cardId].controller : e.playerId, controller, s, ctx)) return false
      return validCard(t.ValidCard, e.cardId)
    case 'LifeGained':
    case 'LifeLost':
      return e.mode === t.Mode && relPlayer(t.ValidPlayer, e.playerId, controller, s, ctx)
    case 'Discarded':
      return e.mode === 'Discarded' && validCard(t.ValidCard, e.cardId)
    case 'Blocks':
      return e.mode === 'Blocks' && validCard(t.ValidCard, e.cardId)
    case 'AttackerBlocked':
      if (e.mode !== 'AttackerBlocked') return false
      if (t.ValidBlocker && !(e.blockers ?? []).some((b) => validCard(t.ValidBlocker, b))) return false
      return validCard(t.ValidCard, e.cardId)
    case 'AttackerUnblocked':
      return e.mode === 'AttackerUnblocked' && validCard(t.ValidCard, e.cardId)
    case 'TokenCreated':
      return e.mode === 'TokenCreated' && validCard(t.ValidToken ?? t.ValidCard, e.cardId)
    case 'Taps':
    case 'Untaps':
      return e.mode === t.Mode && validCard(t.ValidCard, e.cardId)
  }
  return false
}

/** Does an attack target match an `Attacked`/`AttackedTarget` filter (players, planeswalkers, battles)? */
function attackedMatches(s: GameState, filter: string, target: TargetRef, ctx: FilterCtx): boolean {
  return matchTarget(s, target, filter, ctx)
}

/**
 * "Whenever one or more [ValidAttackers] attack [AttackedTarget]": the attackers that count.
 * Returns undefined if the trigger does not apply.
 */
export function attackersDeclaredHit(s: GameState, t: Record<string, string>, e: TriggerEvent, ctx: FilterCtx): CardId[] | undefined {
  const all = e.attackers ?? []
  const hits = all.filter((a) => (!t.ValidAttackers || matchCard(s, a.cardId, t.ValidAttackers, ctx)) && (!t.AttackedTarget || attackedMatches(s, t.AttackedTarget, a.target, ctx)))
  const need = t.ValidAttackersAmount ?? 'GE1'
  if (!compare(hits.length, need)) return undefined
  return hits.map((a) => a.cardId)
}

/** Minimal `ValidSA` support for cast triggers; unknown conditions do not trigger (safer than firing for everything). */
function spellAbilityMatches(filter: string, e: TriggerEvent): boolean {
  return filter.split(',').some((alt) => {
    const props = alt.trim().split('.').slice(1).join('.').split('+').filter(Boolean)
    return props.every((p) => {
      if (p === 'singleTarget') return (e.targets?.length ?? 0) === 1
      const m = p.match(/^numTargets ?(GE|LE|EQ|GT|LT)(\d+)$/)
      if (m) return compare(e.targets?.length ?? 0, `${m[1]}${m[2]}`)
      return false
    })
  })
}

/** First hit of a simultaneous damage batch matching a "one or more … deal damage" trigger. */
function batchHit(
  s: GameState, t: Record<string, string>, e: TriggerEvent, validCard: (f: string | undefined, id: CardId | undefined) => boolean, ctx: FilterCtx,
): { sourceId?: CardId; target: TargetRef; amount: number } | undefined {
  if (e.mode !== 'DamageBatch' || !e.hits) return undefined
  if (t.CombatDamage === 'True' && !e.combat) return undefined
  if (t.CombatDamage === 'False' && e.combat) return undefined
  return e.hits.find((h) => (!t.ValidSource || validCard(t.ValidSource, h.sourceId)) && (!t.ValidTarget || matchTarget(s, h.target, t.ValidTarget, ctx)))
}

function interveningIf(s: GameState, sourceId: CardId, controller: PlayerId, t: Record<string, string>, face: 0 | 1): boolean {
  const ctx: FilterCtx = { controller, sourceId }
  if (t.IsPresent) {
    const zone = (t.PresentZone ?? 'Battlefield').toLowerCase()
    let pool: CardId[] = s.battlefield
    if (zone !== 'battlefield') {
      pool = []
      for (const p of s.players) pool = pool.concat((p as unknown as Record<string, CardId[]>)[zone] ?? [])
    }
    const n = pool.filter((id) => matchCard(s, id, t.IsPresent, ctx)).length
    if (!compare(n, t.PresentCompare ?? 'GE1')) return false
  }
  if (t.CheckSVar) {
    const script = faceData(s, sourceId).script
    void face
    const v = amountBase(s, t.CheckSVar, script, ctx, 0)
    if (!compare(v, t.SVarCompare ?? 'GE1')) return false
  }
  if (t.PlayerTurn === 'True' && s.activePlayerId !== controller) return false
  if (t.OpponentTurn === 'True' && s.activePlayerId === controller) return false
  return true
}

/** Collect triggers that match an event into `internal.pendingTriggers`. */
export function fireEvent(s: GameState, e: TriggerEvent): void {
  const ii = internal(s)
  if (!ii || ii.phase !== 'playing') return
  const seen = new Set<CardId>()
  const candidates: CardId[] = []
  const add = (id: CardId) => {
    if (!seen.has(id) && s.cards[id]) {
      seen.add(id)
      candidates.push(id)
    }
  }
  s.battlefield.forEach(add)
  if (e.mode === 'ChangesZone' && e.from === 'battlefield') ii.lkiLeft.forEach(add)
  if (e.mode === 'Cycled' && e.cardId) add(e.cardId)
  for (const p of s.players) {
    if (p.eliminated) continue
    p.command.forEach(add)
    p.graveyard.forEach(add)
  }
  for (const sid of candidates) {
    // quick reject: neither face has triggers (most tokens and lands)
    const def = defOf(s, sid)
    if (!scriptOf(def, 0)?.triggers.length && !(def.back && scriptOf(def, 1)?.triggers.length)) continue
    const c = s.cards[sid]
    const fd = faceData(s, sid)
    const script = fd.script
    if (!script?.triggers.length) continue
    const leftNow = ii.lkiLeft.includes(sid) && c.zone !== 'battlefield'
    const controller = c.zone === 'battlefield' ? c.controller : c.owner
    script.triggers.forEach((t, idx) => {
      if (t.Static === 'True') return
      const zones = (t.TriggerZones ?? 'Battlefield').split(',').map((x) => x.trim())
      // "when you cycle CARDNAME" looks back at the card that just went to the graveyard
      const selfCycle = e.mode === 'Cycled' && sid === e.cardId && t.Mode === 'Cycled'
      const inZone = selfCycle || (leftNow ? zones.includes('Battlefield') : zones.includes(zoneName(c.zone)))
      if (!inZone) return
      // look-back triggers of cards that already left only for leave events
      if (leftNow && !(e.mode === 'ChangesZone' && e.from === 'battlefield')) return
      if (!SUPPORTED_MODES.has(t.Mode)) {
        if (eventCouldMatch(t.Mode, e.mode)) warnUnsupported(s, `trigger:${t.Mode}`)
        return
      }
      if (!matches(s, sid, controller, t, e)) return
      if (!interveningIf(s, sid, controller, t, fd.face)) return
      if (!t.Execute) return
      let ev = e
      if (e.mode === 'AttackersDeclared') {
        const hits = attackersDeclaredHit(s, t, e, { controller, sourceId: sid })
        if (hits) ev = { ...e, amount: hits.length }
      }
      if (e.mode === 'DamageBatch') {
        const h = batchHit(s, t, e, (f, id) => !f || (!!id && !!s.cards[id] && matchCard(s, id, f, { controller, sourceId: sid })), { controller, sourceId: sid })
        if (h) ev = { ...e, sourceId: h.sourceId, target: h.target, amount: h.amount, playerId: h.target.kind === 'player' ? h.target.id : e.playerId }
      }
      ii.pendingTriggers.push({ sourceId: sid, controller, triggerIndex: idx, face: fd.face, event: ev })
    })
  }
  // delayed triggers
  if (e.mode === 'Phase') {
    for (const d of [...ii.delayedTriggers]) {
      if (d.mode !== 'Phase' || s.turn < d.fromTurn) continue
      const phases = (d.phase ?? '').split(',').map((x) => x.trim())
      if (!phases.includes(e.phase ?? '')) continue
      if (d.validPlayer === 'You' && e.playerId !== d.controller) continue
      if (d.validPlayer === 'Opponent' && e.playerId === d.controller) continue
      ii.delayedTriggers = ii.delayedTriggers.filter((x) => x.id !== d.id)
      ii.pendingTriggers.push({ sourceId: d.sourceId, controller: d.controller, triggerIndex: -1, face: d.face, event: e, execute: d.execute, delayedId: d.id, remembered: d.remembered })
    }
  }
}

function eventCouldMatch(mode: string, evMode: string): boolean {
  // avoid counting unsupported trigger modes on every unrelated event: count once per related event family
  if (mode.startsWith('ChangesZone')) return evMode === 'ChangesZone'
  if (mode === 'Phase') return evMode === 'Phase'
  if (mode === 'Exploited' || mode === 'Explored') return evMode === 'ChangesZone'
  return evMode === 'SpellCast' // sample unsupported modes at a stable, moderate rate
}

/** Description of a pending trigger for logs/stack. */
export function triggerDescription(s: GameState, pt: PendingTrigger): string {
  const script = faceData(s, pt.sourceId).script
  if (pt.execute) return script?.svars[pt.execute]?.match(/SpellDescription\$ ([^|]+)/)?.[1]?.trim() ?? 'Verzögerte Fähigkeit'
  const t = script?.triggers[pt.triggerIndex]
  return (t?.TriggerDescription ?? '').replace(/CARDNAME/g, faceData(s, pt.sourceId).name).trim()
}

export function triggerTargetsDefault(): TargetRef[] {
  return []
}
