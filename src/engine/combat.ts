/**
 * Combat: attack/block legality, declarations (AI + human decisions), damage steps.
 */
import type { CardId, GameState, PlayerId, TargetRef } from './types'
import { cardName, emitUi, internal, log, nextId, opponents, player, playerName } from './util'
import { characteristics, hasKeyword, isCreature, powerOf, toughnessOf } from './views'
import { dealDamage, setTapped } from './core'
import { fireEvent } from './triggers'

export function defenderOf(s: GameState, t: TargetRef): PlayerId | undefined {
  if (t.kind === 'player') return t.id
  if (t.kind === 'card') return s.cards[t.id]?.controller
  return undefined
}

export function canAttack(s: GameState, cid: CardId): boolean {
  const c = s.cards[cid]
  if (!c || c.zone !== 'battlefield' || c.tapped) return false
  if (c.controller !== s.activePlayerId) return false
  if (!isCreature(s, cid)) return false
  const ch = characteristics(s, cid)
  if (ch.kw.has('defender') || ch.kw.has('cantattack')) return false
  if (c.summoningSick && !ch.kw.has('haste')) return false
  return true
}

/** Legal attack targets: opponents, their planeswalkers and battles. */
export function attackTargets(s: GameState, attackerId: CardId): TargetRef[] {
  const c = s.cards[attackerId]
  if (!c) return []
  const out: TargetRef[] = []
  for (const opp of opponents(s, c.controller)) {
    out.push({ kind: 'player', id: opp.id })
  }
  for (const id of s.battlefield) {
    const x = s.cards[id]
    if (x.controller === c.controller) continue
    if (s.players.find((p) => p.id === x.controller)?.eliminated) continue
    const types = characteristics(s, id).types
    if (types.includes('Planeswalker') || types.includes('Battle')) out.push({ kind: 'card', id })
  }
  return out
}

export function defaultAttackTarget(s: GameState, attackerId: CardId): TargetRef | null {
  const c = s.cards[attackerId]
  if (!c) return null
  const opps = opponents(s, c.controller)
  if (!opps.length) return null
  // next opponent in turn order
  const idx = s.players.findIndex((p) => p.id === c.controller)
  for (let i = 1; i <= s.players.length; i++) {
    const p = s.players[(idx + i) % s.players.length]
    if (!p.eliminated && p.id !== c.controller) return { kind: 'player', id: p.id }
  }
  return { kind: 'player', id: opps[0].id }
}

export function canBlock(s: GameState, blockerId: CardId): boolean {
  const c = s.cards[blockerId]
  if (!c || c.zone !== 'battlefield' || c.tapped) return false
  if (!isCreature(s, blockerId)) return false
  if (characteristics(s, blockerId).kw.has('cantblock')) return false
  return true
}

export function canBlockAttacker(s: GameState, blockerId: CardId, attackerId: CardId): boolean {
  if (!canBlock(s, blockerId) || !s.combat) return false
  const atk = s.combat.attackers.find((a) => a.cardId === attackerId)
  if (!atk) return false
  const blocker = s.cards[blockerId]
  if (defenderOf(s, atk.target) !== blocker.controller) return false
  const a = characteristics(s, attackerId)
  const b = characteristics(s, blockerId)
  if (a.kw.has('unblockable')) return false
  if (a.kw.has('flying') && !b.kw.has('flying') && !b.kw.has('reach')) return false
  if (a.kw.has('horsemanship') && !b.kw.has('horsemanship')) return false
  if (a.kw.has('shadow') !== b.kw.has('shadow')) return false
  if (a.kw.has('fear') && !b.types.includes('Artifact') && !b.colors.includes('B')) return false
  if (a.kw.has('intimidate') && !b.types.includes('Artifact') && !b.colors.some((col) => a.colors.includes(col))) return false
  const colorWord: Record<string, string> = { W: 'white', U: 'blue', B: 'black', R: 'red', G: 'green' }
  for (const col of b.colors) if (a.kw.has(`protection from ${colorWord[col]}`)) return false
  return true
}

export function blockOptions(s: GameState, blockerId: CardId): CardId[] {
  if (!s.combat) return []
  return s.combat.attackers.map((a) => a.cardId).filter((aid) => canBlockAttacker(s, blockerId, aid))
}

export function attackCandidates(s: GameState): CardId[] {
  return s.battlefield.filter((id) => canAttack(s, id))
}

/** Defending players that are being attacked (APNAP order). */
export function defendingPlayers(s: GameState): PlayerId[] {
  if (!s.combat) return []
  const set = new Set<PlayerId>()
  for (const a of s.combat.attackers) {
    const d = defenderOf(s, a.target)
    if (d) set.add(d)
  }
  return s.players.filter((p) => set.has(p.id) && !p.eliminated).map((p) => p.id)
}

export function blockCandidates(s: GameState, pid: PlayerId): CardId[] {
  if (!s.combat) return []
  return s.battlefield.filter((id) => s.cards[id].controller === pid && blockOptions(s, id).length > 0)
}

export function attackersAgainst(s: GameState, pid: PlayerId): CardId[] {
  if (!s.combat) return []
  return s.combat.attackers.filter((a) => defenderOf(s, a.target) === pid).map((a) => a.cardId)
}

/** Validate and commit attackers. Returns an error text if invalid. */
export function commitAttackers(s: GameState, list: { cardId: CardId; target: TargetRef }[], ro: GameState = s): string | undefined {
  const seen = new Set<CardId>()
  const valid: { cardId: CardId; target: TargetRef }[] = []
  // legal targets only depend on the attacker's controller
  const byController = new Map<PlayerId, TargetRef[]>()
  for (const a of list) {
    if (seen.has(a.cardId)) continue
    seen.add(a.cardId)
    if (!ro.cards[a.cardId] || !canAttack(ro, a.cardId)) return `${cardName(s, a.cardId)} kann nicht angreifen.`
    const target = a.target ?? defaultAttackTarget(ro, a.cardId)
    const ctrl = ro.cards[a.cardId].controller
    if (!byController.has(ctrl)) byController.set(ctrl, attackTargets(ro, a.cardId))
    if (!target || !byController.get(ctrl)!.some((t) => t.kind === target.kind && t.id === target.id)) return `${cardName(s, a.cardId)}: ungültiges Angriffsziel.`
    valid.push({ cardId: a.cardId, target })
  }
  s.combat = { attackers: valid, blockers: [], blocksDeclared: [] }
  if (!valid.length) {
    log(s, `${playerName(s, s.activePlayerId)} greift nicht an.`, 'combat', s.activePlayerId)
    return undefined
  }
  for (const a of valid) {
    if (!hasKeyword(s, a.cardId, 'vigilance')) setTapped(s, a.cardId, true)
    emitUi(s, { kind: 'attack', attackerId: a.cardId, target: a.target })
  }
  const byTarget = new Map<string, CardId[]>()
  for (const a of valid) {
    const k = a.target.kind === 'player' ? playerName(s, a.target.id) : cardName(s, a.target.id)
    byTarget.set(k, [...(byTarget.get(k) ?? []), a.cardId])
  }
  for (const [k, ids] of byTarget) log(s, `${playerName(s, s.activePlayerId)} greift ${k} an mit ${ids.map((id) => cardName(s, id)).join(', ')}.`, 'combat', s.activePlayerId, ids)
  for (const a of valid) fireEvent(s, { mode: 'Attacks', cardId: a.cardId, playerId: s.activePlayerId, defender: a.target })
  fireEvent(s, { mode: 'AttackersDeclared', playerId: s.activePlayerId, amount: valid.length, attackers: valid.map((a) => ({ cardId: a.cardId, target: a.target })) })
  return undefined
}

/** Validate and commit blockers of one defending player. */
export function commitBlockers(s: GameState, pid: PlayerId, blocks: { blockerId: CardId; attackerId: CardId }[], ro: GameState = s): string | undefined {
  if (!s.combat) return 'Kein Kampf.'
  const seen = new Set<CardId>()
  const valid: { blockerId: CardId; attackerId: CardId }[] = []
  for (const b of blocks) {
    if (seen.has(b.blockerId)) continue
    seen.add(b.blockerId)
    if (s.cards[b.blockerId]?.controller !== pid) return `${cardName(s, b.blockerId)} gehört dir nicht.`
    if (!canBlockAttacker(ro, b.blockerId, b.attackerId)) return `${cardName(s, b.blockerId)} kann ${cardName(s, b.attackerId)} nicht blocken.`
    valid.push(b)
  }
  // menace: needs two or more blockers
  for (const aid of new Set(valid.map((v) => v.attackerId))) {
    const n = valid.filter((v) => v.attackerId === aid).length + s.combat.blockers.filter((v) => v.attackerId === aid).length
    if (n === 1 && hasKeyword(ro, aid, 'menace')) return `${cardName(s, aid)} hat Bedrohlich und muss von mindestens zwei Kreaturen geblockt werden.`
  }
  s.combat.blockers.push(...valid)
  s.combat.blocksDeclared.push(pid)
  for (const b of valid) emitUi(s, { kind: 'block', blockerId: b.blockerId, attackerId: b.attackerId })
  if (valid.length) {
    log(s, `${playerName(s, pid)} blockt: ${valid.map((b) => `${cardName(s, b.blockerId)} → ${cardName(s, b.attackerId)}`).join(', ')}.`, 'combat', pid, valid.map((b) => b.blockerId))
  } else if (attackersAgainst(s, pid).length) log(s, `${playerName(s, pid)} blockt nicht.`, 'combat', pid)
  for (const b of valid) fireEvent(s, { mode: 'Blocks', cardId: b.blockerId, playerId: pid, target: { kind: 'card', id: b.attackerId } })
  for (const aid of new Set(valid.map((v) => v.attackerId))) fireEvent(s, { mode: 'AttackerBlocked', cardId: aid, playerId: s.activePlayerId, blockers: s.combat.blockers.filter((b) => b.attackerId === aid).map((b) => b.blockerId) })
  return undefined
}

/** After all blockers are declared: unblocked triggers + marking blocked attackers. */
export function finishBlocks(s: GameState): void {
  if (!s.combat) return
  const blocked = new Set(s.combat.blockers.map((b) => b.attackerId))
  internal(s).blockedAttackers = [...blocked]
  for (const a of s.combat.attackers) if (!blocked.has(a.cardId)) fireEvent(s, { mode: 'AttackerUnblocked', cardId: a.cardId, playerId: s.activePlayerId })
}

function wasBlocked(s: GameState, aid: CardId): boolean {
  return !!internal(s).blockedAttackers?.includes(aid) || !!s.combat?.blockers.some((b) => b.attackerId === aid)
}

export function combatHasFirstStrike(s: GameState): boolean {
  if (!s.combat) return false
  const ids = [...s.combat.attackers.map((a) => a.cardId), ...s.combat.blockers.map((b) => b.blockerId)]
  return ids.some((id) => hasKeyword(s, id, 'first strike') || hasKeyword(s, id, 'double strike'))
}

function dealsDamageThisStep(s: GameState, id: CardId, first: boolean, fsHappened: boolean): boolean {
  const fs = hasKeyword(s, id, 'first strike')
  const ds = hasKeyword(s, id, 'double strike')
  if (first) return fs || ds
  if (!fsHappened) return true
  return ds || !fs
}

/** Combat damage step (first strike or regular). */
export function combatDamage(s: GameState, first: boolean): void {
  const combat = s.combat
  if (!combat) return
  const fsHappened = !!combat.firstStrikeDone
  type Hit = { source: CardId; target: TargetRef; amount: number }
  const hits: Hit[] = []
  for (const a of combat.attackers) {
    const aid = a.cardId
    const ac = s.cards[aid]
    if (!ac || ac.zone !== 'battlefield') continue
    if (!dealsDamageThisStep(s, aid, first, fsHappened)) continue
    let power = Math.max(0, powerOf(s, aid))
    if (power <= 0) continue
    const blockers = combat.blockers.filter((b) => b.attackerId === aid && s.cards[b.blockerId]?.zone === 'battlefield').map((b) => b.blockerId)
    const trample = hasKeyword(s, aid, 'trample')
    const deathtouch = hasKeyword(s, aid, 'deathtouch')
    if (!blockers.length) {
      if (wasBlocked(s, aid) && !trample) continue
      if (a.target.kind === 'card' && s.cards[a.target.id]?.zone !== 'battlefield') continue
      hits.push({ source: aid, target: a.target, amount: power })
      continue
    }
    for (let i = 0; i < blockers.length && power > 0; i++) {
      const bid = blockers[i]
      const last = i === blockers.length - 1
      const lethal = deathtouch ? 1 : Math.max(0, toughnessOf(s, bid) - s.cards[bid].damage)
      let assign = Math.min(power, Math.max(lethal, 0))
      if (last && !trample) assign = power
      if (assign <= 0 && !last) continue
      if (assign > 0) hits.push({ source: aid, target: { kind: 'card', id: bid }, amount: assign })
      power -= assign
    }
    if (power > 0 && trample) {
      const t = a.target
      if (t.kind === 'player' || s.cards[t.id]?.zone === 'battlefield') hits.push({ source: aid, target: t, amount: power })
    }
  }
  for (const b of combat.blockers) {
    const bid = b.blockerId
    if (s.cards[bid]?.zone !== 'battlefield' || s.cards[b.attackerId]?.zone !== 'battlefield') continue
    if (!dealsDamageThisStep(s, bid, first, fsHappened)) continue
    const power = Math.max(0, powerOf(s, bid))
    if (power > 0) hits.push({ source: bid, target: { kind: 'card', id: b.attackerId }, amount: power })
  }
  if (first) combat.firstStrikeDone = true
  if (!hits.length) return
  const summary = new Map<string, number>()
  for (const h of hits) {
    dealDamage(s, h.source, h.target, h.amount, true)
    if (h.target.kind === 'player') summary.set(h.target.id, (summary.get(h.target.id) ?? 0) + h.amount)
  }
  for (const [pid, n] of summary) log(s, `${playerName(s, pid)} erleidet ${n} Kampfschaden (Leben: ${player(s, pid).life}).`, 'damage', pid)
  fireEvent(s, { mode: 'DamageBatch', combat: true, hits: hits.map((h) => ({ sourceId: h.source, target: h.target, amount: h.amount })) })
  void nextId
}

export function clearCombat(s: GameState): void {
  s.combat = null
  internal(s).blockedAttackers = undefined
}

// ------------------------------------------------------------------ preview

export interface CombatPreview {
  /** creatures, planeswalkers and battles that would be dealt damage */
  cards: Record<CardId, { damage: number; dies: boolean }>
  /** players whose life / poison / commander damage would change */
  players: Record<PlayerId, { lifeBefore: number; lifeAfter: number; poison: number; dies: boolean; why?: string }>
}

/**
 * Outcome of the combat damage for the given attackers/blockers, computed on a throwaway copy of the
 * state (first strike, trample, deathtouch, lifelink, infect, commander damage …). Combat tricks and
 * triggers are not taken into account. Call it on a mutable draft – the caller discards the result.
 */
export function previewCombatOn(
  s: GameState,
  attackers: { cardId: CardId; target: TargetRef }[],
  blockers: { blockerId: CardId; attackerId: CardId }[],
  firstStrikeDone = false,
): CombatPreview {
  const before = new Map(s.players.map((p) => [p.id, { life: p.life, poison: p.poison, cmd: { ...p.commanderDamage } }]))
  const tracked = new Set<CardId>()
  for (const a of attackers) {
    tracked.add(a.cardId)
    if (a.target.kind === 'card') tracked.add(a.target.id)
  }
  for (const b of blockers) tracked.add(b.blockerId)
  s.combat = { attackers: attackers.map((a) => ({ ...a })), blockers: blockers.map((b) => ({ ...b })), blocksDeclared: [], firstStrikeDone }
  internal(s).blockedAttackers = [...new Set(blockers.map((b) => b.attackerId))]

  const lethal = (id: CardId): boolean => {
    const c = s.cards[id]
    if (!c || c.zone !== 'battlefield') return false
    const ch = characteristics(s, id)
    if (ch.types.includes('Creature')) {
      const t = ch.toughness ?? 0
      if (t <= 0) return true
      if (ch.kw.has('indestructible')) return false
      return c.damage >= t || (!!c.damagedByDeathtouch && c.damage > 0)
    }
    if (ch.types.includes('Planeswalker')) return (c.counters.loyalty ?? 0) <= 0
    if (ch.types.includes('Battle')) return c.counters.defense !== undefined && c.counters.defense <= 0
    return false
  }
  const dead = new Set<CardId>()
  const sweep = () => {
    for (const id of tracked) {
      if (!dead.has(id) && lethal(id)) {
        dead.add(id)
        s.cards[id].zone = 'graveyard' // only for the following damage step
      }
    }
  }
  const damageTaken = new Map<CardId, number>()
  const record = () => {
    for (const id of tracked) {
      const c = s.cards[id]
      if (!c) continue
      const ch = characteristics(s, id)
      let dmg = c.damage
      if (ch.types.includes('Planeswalker') && !ch.types.includes('Creature')) dmg = 0
      damageTaken.set(id, dmg)
    }
  }
  const startDamage = new Map([...tracked].map((id) => [id, s.cards[id]?.damage ?? 0]))
  const startCounters = new Map([...tracked].map((id) => [id, { ...(s.cards[id]?.counters ?? {}) }]))
  if (!firstStrikeDone && combatHasFirstStrike(s)) {
    combatDamage(s, true)
    sweep()
  }
  combatDamage(s, false)
  record()
  sweep()

  const cards: CombatPreview['cards'] = {}
  for (const id of tracked) {
    const c = s.cards[id]
    if (!c) continue
    const c0 = startCounters.get(id) ?? {}
    const dmg =
      (damageTaken.get(id) ?? 0) -
      (startDamage.get(id) ?? 0) +
      ((c.counters['-1/-1'] ?? 0) - (c0['-1/-1'] ?? 0)) +
      ((c0.loyalty ?? 0) - (c.counters.loyalty ?? 0)) +
      ((c0.defense ?? 0) - (c.counters.defense ?? 0))
    if (dmg > 0 || dead.has(id)) cards[id] = { damage: Math.max(0, dmg), dies: dead.has(id) }
  }
  const players: CombatPreview['players'] = {}
  for (const p of s.players) {
    const b = before.get(p.id)!
    if (p.eliminated) continue
    const cmdChanged = Object.keys(p.commanderDamage).some((k) => p.commanderDamage[k] !== (b.cmd[k] ?? 0))
    if (p.life === b.life && p.poison === b.poison && !cmdChanged) continue
    let why: string | undefined
    if (p.life <= 0) why = 'keine Lebenspunkte'
    else if (p.poison >= 10) why = '10 Giftmarken'
    else {
      const cmd = Object.entries(p.commanderDamage).find(([, n]) => n >= s.rules.commanderDamageLimit)
      if (cmd) why = `${s.rules.commanderDamageLimit} Commanderschaden von ${cardName(s, cmd[0])}`
    }
    players[p.id] = { lifeBefore: b.life, lifeAfter: p.life, poison: p.poison, dies: !!why, why }
  }
  return { cards, players }
}
