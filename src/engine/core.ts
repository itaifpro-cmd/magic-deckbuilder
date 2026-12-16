/**
 * Core state mutations: zone changes, drawing, damage, life, counters, tokens, elimination.
 * All functions operate on an immer draft.
 */
import type { CardDef, CardId, CardInstance, CardPrint, GameState, PlayerId, TargetRef, ZoneName } from './types'
import { card, cardName, defOf, detach, emitUi, internal, log, nextId, player, playerName, shuffleInPlace, warnUnsupported } from './util'
import { characteristics, faceData, hasKeyword, isCreature } from './views'
import { fireEvent } from './triggers'
import { svarAbility } from './forge/parse'
import { matchCard } from './filters'
import { compare } from './views'
import { counterKey } from './mana'
import { amountBase } from './amounts'

const ZONE_LABEL: Record<ZoneName, string> = {
  library: 'Bibliothek',
  hand: 'Hand',
  battlefield: 'Schlachtfeld',
  graveyard: 'Friedhof',
  exile: 'Exil',
  command: 'Kommandozone',
  stack: 'Stapel',
}
export const zoneLabel = (z: ZoneName) => ZONE_LABEL[z]

export interface MoveOpts {
  position?: 'top' | 'bottom' | 'random' | number
  tapped?: boolean
  controller?: PlayerId
  silent?: boolean
  cause?: 'destroy' | 'sacrifice' | 'discard' | 'mill' | 'draw' | 'resolve' | 'counter' | 'manual' | 'sba' | 'effect' | 'cast' | 'cost'
  /** skip the commander replacement (manual moves by the owner) */
  noCommanderReplacement?: boolean
}

function resetOnLeave(c: CardInstance) {
  c.tapped = false
  c.damage = 0
  c.damagedByDeathtouch = false
  c.counters = {}
  c.modifiers = []
  c.attachedTo = undefined
  c.summoningSick = false
  c.transformed = false
  c.faceDown = false
  c.abilityUses = undefined
  c.activatedThisTurn = false
  c.controller = c.owner
  c.castFace = undefined
  c.chosenType = undefined
  c.exileOnLeave = undefined
  c.cast = undefined
}

/** Move a card to a zone (with commander replacement, triggers and bookkeeping). Returns the zone it ended in. */
export function moveCard(s: GameState, cid: CardId, toIn: ZoneName, opts: MoveOpts = {}): ZoneName {
  const c = card(s, cid)
  const from = c.zone
  let to = toIn
  if (
    c.isCommander && !opts.noCommanderReplacement && s.rules.autoCommanderReturn && from !== 'command' &&
    (to === 'graveyard' || to === 'exile' || to === 'library')
  ) {
    to = 'command'
    log(s, `${cardName(s, cid)} kehrt in die Kommandozone zurück.`, 'zone', c.owner, [cid])
  }
  if (from === to && to !== 'library' && to !== 'battlefield') return to
  if (from === 'battlefield' && to === 'battlefield') {
    // control change or re-entry handled elsewhere
    if (opts.controller) c.controller = opts.controller
    return to
  }

  // leave old zone
  if (from === 'stack') {
    const i = s.stack.findIndex((x) => x.sourceId === cid && x.kind === 'spell' && !(x.ctx as { copy?: boolean } | undefined)?.copy)
    if (i >= 0) s.stack.splice(i, 1)
  } else {
    detach(s, cid)
  }
  if (from === 'battlefield') {
    // unattach everything attached to it
    for (const id of s.battlefield) if (s.cards[id].attachedTo === cid) s.cards[id].attachedTo = undefined
    if (s.combat) {
      s.combat.attackers = s.combat.attackers.filter((a) => a.cardId !== cid)
      s.combat.blockers = s.combat.blockers.filter((b) => b.blockerId !== cid && b.attackerId !== cid)
    }
    internal(s).lkiLeft.push(cid)
  }
  const prevController = c.controller
  if (from === 'battlefield' || to !== 'battlefield') {
    resetOnLeave(c)
  }
  c.revealed = false
  c.onAdventure = false
  c.enteredTurn = s.turn

  // enter new zone
  c.zone = to
  const owner = player(s, c.owner)
  switch (to) {
    case 'battlefield':
      enterBattlefield(s, c, opts.controller ?? (from === 'stack' ? prevController : c.owner), !!opts.tapped)
      break
    case 'library': {
      const pos = opts.position ?? 'top'
      if (pos === 'top') owner.library.unshift(cid)
      else if (pos === 'bottom') owner.library.push(cid)
      else if (pos === 'random') {
        owner.library.push(cid)
        shuffleInPlace(s, owner.library)
      } else owner.library.splice(Math.max(0, Math.min(owner.library.length, pos)), 0, cid)
      break
    }
    case 'hand':
      owner.hand.push(cid)
      break
    case 'graveyard':
      owner.graveyard.push(cid)
      break
    case 'exile':
      owner.exile.push(cid)
      break
    case 'command':
      owner.command.push(cid)
      break
    case 'stack':
      break
  }
  if (!opts.silent) emitUi(s, { kind: 'zone', cardId: cid, from, to })
  fireEvent(s, { mode: 'ChangesZone', cardId: cid, from, to, playerId: c.owner })
  if (opts.cause === 'discard') fireEvent(s, { mode: 'Discarded', cardId: cid, playerId: c.owner })
  if (opts.cause === 'sacrifice') fireEvent(s, { mode: 'Sacrificed', cardId: cid, playerId: prevController })
  return to
}

/** Put a card instance onto the battlefield (used by moveCard and token creation). */
export function enterBattlefield(s: GameState, c: CardInstance, controller: PlayerId, tapped: boolean): void {
  const ii = internal(s)
  c.controller = controller
  c.zone = 'battlefield'
  c.tapped = tapped
  c.summoningSick = true
  c.damage = 0
  c.timestamp = ++ii.ts
  c.enteredTurn = s.turn
  if (!s.battlefield.includes(c.id)) s.battlefield.push(c.id)
  const fd = faceData(s, c.id)
  const script = fd.script
  // planeswalker loyalty
  if (fd.loyalty && /Planeswalker/.test(fd.typeLine)) c.counters.loyalty = Number(fd.loyalty) || 0
  if (fd.def.defense && /Battle/.test(fd.typeLine)) c.counters.defense = Number(fd.def.defense) || 0
  if (!script) return
  // etbCounter keyword: "etbCounter:P1P1:2"
  for (const k of script.keywords) {
    const m = k.match(/^etbCounter:(\w+):(\w+)/)
    if (m) {
      const n = amountBase(s, m[2], script, { controller, sourceId: c.id }, 1)
      const key = counterKey(m[1])
      c.counters[key] = (c.counters[key] ?? 0) + n
    }
  }
  // "As CARDNAME enters, choose a creature type" (K:ETBReplacement:Other:ChooseCT)
  for (const k of script.keywords) {
    const m = k.match(/^ETBReplacement:\w+:(\w+)/)
    if (!m) continue
    const ab = svarAbility(script, m[1])
    if (ab?.api === 'ChooseType') chooseTypeOnEntry(s, c, controller)
  }
  // ETB replacement effects of the card itself (enters tapped / with counters)
  for (const r of script.replacements) {
    if (r.Event !== 'Moved' || !/Battlefield/.test(r.Destination ?? '') || !/Card\.Self/.test(r.ValidCard ?? '')) continue
    const ab = svarAbility(script, r.ReplaceWith)
    if (!ab) continue
    const ctx = { controller, sourceId: c.id }
    if (ab.params.ConditionPresent) {
      const n = s.battlefield.filter((id) => id !== c.id && matchCard(s, id, ab.params.ConditionPresent, ctx)).length
      if (!compare(n, ab.params.ConditionCompare ?? 'GE1')) continue
    }
    if (ab.params.ConditionCheckSVar) {
      const v = amountBase(s, ab.params.ConditionCheckSVar, script, ctx, 0)
      if (!compare(v, ab.params.ConditionSVarCompare ?? 'GE1')) continue
    }
    if (ab.api === 'Tap') {
      const unless = ab.params.UnlessCost
      const lifeM = unless?.match(/PayLife<(\d+)>/)
      if (lifeM) {
        const p = player(s, controller)
        const n = Number(lifeM[1])
        if (p.life > Math.max(12, n + 8)) {
          p.life -= n
          emitUi(s, { kind: 'life', playerId: p.id, delta: -n })
          log(s, `${p.name} zahlt ${n} Leben – ${cardName(s, c.id)} kommt ungetappt.`, 'life', p.id, [c.id])
          continue
        }
      } else if (unless) {
        continue
      }
      c.tapped = true
    } else if (ab.api === 'PutCounter') {
      const n = amountBase(s, ab.params.CounterNum ?? '1', script, ctx, 1)
      const key = counterKey(ab.params.CounterType ?? 'P1P1')
      c.counters[key] = (c.counters[key] ?? 0) + n
    } else if (ab.api === 'ChooseType') {
      chooseTypeOnEntry(s, c, controller)
    } else {
      warnUnsupported(s, `etbReplace:${ab.api}`)
    }
  }
  if (script.svars.__synthetic && /enters (the battlefield )?tapped\.?$/im.test(fd.def.oracleText) && !/unless/i.test(fd.def.oracleText)) c.tapped = true
}

/** Creature types of a player's cards, most frequent first. */
export function creatureTypesByFrequency(s: GameState, pid: PlayerId): string[] {
  const p = player(s, pid)
  const counts = new Map<string, number>()
  for (const id of [...p.library, ...p.hand, ...p.graveyard, ...p.command, ...s.battlefield.filter((x) => s.cards[x].controller === pid)]) {
    const tl = defOf(s, id).typeLine ?? ''
    const [types, subs] = tl.split(/\s+[—-]\s+/)
    if (!subs || !/Creature|Kindred|Tribal/.test(types)) continue
    for (const st of subs.split(/\s+/)) if (st) counts.set(st, (counts.get(st) ?? 0) + 1)
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => k)
}

/** Replacement "as this enters, choose a creature type": chosen automatically (most prominent type). */
function chooseTypeOnEntry(s: GameState, c: CardInstance, controller: PlayerId): void {
  const t = creatureTypesByFrequency(s, controller)[0] ?? 'Human'
  c.chosenType = t
  log(s, `${cardName(s, c.id)}: gewählter Kreaturentyp ${t} (automatisch).`, 'info', controller, [c.id])
}

export function shuffleLibrary(s: GameState, pid: PlayerId): void {
  shuffleInPlace(s, player(s, pid).library)
  emitUi(s, { kind: 'shuffle', playerId: pid })
}

export function drawCards(s: GameState, pid: PlayerId, n: number): number {
  const p = player(s, pid)
  if (p.eliminated) return 0
  let drawn = 0
  for (let i = 0; i < n; i++) {
    const top = p.library[0]
    if (!top) {
      if (!internal(s).drewFromEmpty.includes(pid)) internal(s).drewFromEmpty.push(pid)
      break
    }
    moveCard(s, top, 'hand', { silent: true, cause: 'draw' })
    drawn++
    const ii = internal(s)
    const counts = (ii.drawsThisTurn ??= {})
    counts[pid] = (counts[pid] ?? 0) + 1
    fireEvent(s, { mode: 'Drawn', cardId: top, playerId: pid, drawNumber: counts[pid] })
  }
  if (drawn) {
    emitUi(s, { kind: 'draw', playerId: pid, count: drawn })
    if (s.stats[pid]) s.stats[pid].cardsDrawn += drawn
  }
  return drawn
}

export function gainLife(s: GameState, pid: PlayerId, n: number): void {
  if (n <= 0) return
  const p = player(s, pid)
  if (p.eliminated) return
  p.life += n
  emitUi(s, { kind: 'life', playerId: pid, delta: n })
  fireEvent(s, { mode: 'LifeGained', playerId: pid, amount: n })
}

export function loseLife(s: GameState, pid: PlayerId, n: number): void {
  if (n <= 0) return
  const p = player(s, pid)
  if (p.eliminated) return
  p.life -= n
  emitUi(s, { kind: 'life', playerId: pid, delta: -n })
  fireEvent(s, { mode: 'LifeLost', playerId: pid, amount: n })
}

/** Deal damage. Returns the amount actually dealt. */
export function dealDamage(s: GameState, sourceId: CardId | undefined, target: TargetRef, amount: number, combat = false): number {
  if (amount <= 0) return 0
  const src = sourceId ? s.cards[sourceId] : undefined
  const srcCh = sourceId && src ? characteristics(s, sourceId) : null
  const infect = !!srcCh?.kw.has('infect')
  const wither = !!srcCh?.kw.has('wither')
  const deathtouch = !!srcCh?.kw.has('deathtouch')
  const lifelink = !!srcCh?.kw.has('lifelink')
  if (target.kind === 'player') {
    const p = s.players.find((x) => x.id === target.id)
    if (!p || p.eliminated) return 0
    if (infect) {
      p.poison += amount
    } else {
      p.life -= amount
      emitUi(s, { kind: 'life', playerId: p.id, delta: -amount })
    }
    if (combat && src?.isCommander && sourceId) p.commanderDamage[sourceId] = (p.commanderDamage[sourceId] ?? 0) + amount
    if (!infect) fireEvent(s, { mode: 'LifeLost', playerId: p.id, amount })
  } else if (target.kind === 'card') {
    const t = s.cards[target.id]
    if (!t || t.zone !== 'battlefield') return 0
    const ch = characteristics(s, target.id)
    if (ch.types.includes('Planeswalker') && !ch.types.includes('Creature')) {
      t.counters.loyalty = Math.max(0, (t.counters.loyalty ?? 0) - amount)
    } else if (ch.types.includes('Battle')) {
      t.counters.defense = Math.max(0, (t.counters.defense ?? 0) - amount)
    } else if (infect || wither) {
      t.counters['-1/-1'] = (t.counters['-1/-1'] ?? 0) + amount
    } else {
      t.damage += amount
    }
    if (deathtouch && ch.types.includes('Creature')) t.damagedByDeathtouch = true
  } else return 0
  emitUi(s, { kind: 'damage', target, amount, sourceId })
  if (src && s.stats[src.controller]) s.stats[src.controller].damageDealt += amount
  if (lifelink && src) gainLife(s, src.controller, amount)
  fireEvent(s, { mode: 'DamageDone', sourceId, target, amount, combat })
  if (!combat) fireEvent(s, { mode: 'DamageBatch', combat: false, hits: [{ sourceId, target, amount }] })
  return amount
}

export function destroy(s: GameState, cid: CardId): boolean {
  const c = s.cards[cid]
  if (!c || c.zone !== 'battlefield') return false
  if (hasKeyword(s, cid, 'indestructible')) {
    log(s, `${cardName(s, cid)} ist unzerstörbar.`, 'info', c.controller, [cid])
    return false
  }
  const wasCreature = isCreature(s, cid)
  const ctrl = c.controller
  moveCard(s, cid, 'graveyard', { cause: 'destroy' })
  if (wasCreature) {
    for (const p of s.players) if (p.id !== ctrl && s.stats[p.id] && s.activePlayerId === p.id) s.stats[p.id].creaturesKilled++
  }
  return true
}

export function sacrifice(s: GameState, cid: CardId): void {
  const c = s.cards[cid]
  if (!c || c.zone !== 'battlefield') return
  moveCard(s, cid, 'graveyard', { cause: 'sacrifice' })
}

export function addCounters(s: GameState, cid: CardId, key: string, n: number): void {
  const c = s.cards[cid]
  if (!c || n === 0) return
  c.counters[key] = Math.max(0, (c.counters[key] ?? 0) + n)
  if (c.counters[key] === 0) delete c.counters[key]
  if (n > 0) fireEvent(s, { mode: 'CounterAdded', cardId: cid, counter: key, amount: n })
}

export function tokenMultiplier(s: GameState, controller: PlayerId): number {
  let mult = 1
  for (const id of s.battlefield) {
    const c = s.cards[id]
    const script = faceData(s, id).script
    if (!script) continue
    for (const r of script.replacements) {
      if (r.Event !== 'CreateToken') continue
      const ab = svarAbility(script, r.ReplaceWith)
      if (!ab || ab.api !== 'ReplaceToken' || ab.params.Type !== 'Amount') continue
      const valid = r.ValidToken ?? 'Card.YouCtrl'
      const owner = /YouCtrl|YouOwn/.test(valid) ? c.controller === controller : true
      if (owner) mult *= 2
    }
  }
  return mult
}

/** The deck's printing of a token (same name; with several, the one with the same power/toughness). */
function tokenPrintFor(s: GameState, pid: PlayerId, def: CardDef): CardPrint | undefined {
  const list = s.players.find((p) => p.id === pid)?.tokenPrints
  if (!list?.length) return undefined
  const name = def.name.toLowerCase()
  const same = list.filter((t) => t.name.toLowerCase() === name)
  if (!same.length) return undefined
  return (same.find((t) => (t.power ?? '') === (def.power ?? '') && (t.toughness ?? '') === (def.toughness ?? '')) ?? same[0]).print
}

/** Create `count` tokens from a definition. Returns ids. */
export function createTokens(s: GameState, controller: PlayerId, def: CardDef, count: number, opts: { tapped?: boolean; noReplacement?: boolean } = {}): CardId[] {
  const ids: CardId[] = []
  const total = count * (opts.noReplacement ? 1 : tokenMultiplier(s, controller))
  if (!s.defs[def.key] && !def.key.startsWith('copy:')) s.defs[def.key] = def
  const print = def.key.startsWith('copy:') ? undefined : tokenPrintFor(s, controller, def)
  for (let i = 0; i < Math.min(total, 200); i++) {
    const id = nextId(s, 't')
    const inst: CardInstance = {
      id,
      defKey: def.key,
      owner: controller,
      controller,
      zone: 'battlefield',
      tapped: !!opts.tapped,
      summoningSick: true,
      damage: 0,
      counters: {},
      modifiers: [],
      isToken: true,
      tokenDef: s.defs[def.key] ? undefined : def,
      ...(print ? { print } : {}),
    }
    s.cards[id] = inst
    enterBattlefield(s, inst, controller, !!opts.tapped)
    ids.push(id)
    emitUi(s, { kind: 'token', cardId: id })
    fireEvent(s, { mode: 'ChangesZone', cardId: id, from: 'none', to: 'battlefield', playerId: controller })
    fireEvent(s, { mode: 'TokenCreated', cardId: id, playerId: controller })
  }
  return ids
}

export function setTapped(s: GameState, cid: CardId, tapped: boolean): void {
  const c = s.cards[cid]
  if (!c || c.zone !== 'battlefield' || c.tapped === tapped) return
  c.tapped = tapped
  fireEvent(s, { mode: tapped ? 'Taps' : 'Untaps', cardId: cid, playerId: c.controller })
}

export function millCards(s: GameState, pid: PlayerId, n: number): CardId[] {
  const p = player(s, pid)
  const out: CardId[] = []
  for (let i = 0; i < n && p.library.length; i++) {
    const top = p.library[0]
    moveCard(s, top, 'graveyard', { cause: 'mill' })
    out.push(top)
  }
  return out
}

export function attach(s: GameState, cid: CardId, hostId: CardId): void {
  const c = s.cards[cid]
  const h = s.cards[hostId]
  if (!c || !h || h.zone !== 'battlefield' || c.zone !== 'battlefield') return
  c.attachedTo = hostId
}

/** Eliminate a player from the game (rule 800.4). */
export function eliminate(s: GameState, pid: PlayerId, reason: string): void {
  const p = player(s, pid)
  if (p.eliminated) return
  p.eliminated = true
  p.eliminatedReason = reason
  p.eliminatedTurn = s.turn
  internal(s).eliminationOrder.push(pid)
  log(s, `${p.name} scheidet aus (${reason}).`, 'system', pid)
  emitUi(s, { kind: 'eliminated', playerId: pid, reason })
  // objects owned by the player leave the game, control effects end
  for (const id of [...s.battlefield]) {
    const c = s.cards[id]
    if (c.owner === pid) {
      detach(s, id)
      c.zone = 'exile'
    } else if (c.controller === pid) {
      c.controller = c.owner
    }
  }
  s.stack = s.stack.filter((x) => x.controller !== pid)
  if (s.combat) {
    s.combat.attackers = s.combat.attackers.filter((a) => s.cards[a.cardId]?.zone === 'battlefield' && !(a.target.kind === 'player' && a.target.id === pid))
    s.combat.blockers = s.combat.blockers.filter((b) => s.cards[b.blockerId]?.zone === 'battlefield')
  }
  internal(s).pendingTriggers = internal(s).pendingTriggers.filter((t) => t.controller !== pid)
  if (s.pending?.playerId === pid) s.pending = null
  if (s.priorityPlayerId === pid) s.priorityPlayerId = null
  const alive = s.players.filter((x) => !x.eliminated)
  if (alive.length <= 1) {
    s.finished = true
    s.winnerId = alive[0]?.id ?? null
    s.pending = null
    s.priorityPlayerId = null
    log(s, alive[0] ? `${alive[0].name} gewinnt die Partie!` : 'Unentschieden.', 'system', alive[0]?.id)
    emitUi(s, { kind: 'gameOver', winnerId: s.winnerId })
  }
}

export function describeZoneMove(s: GameState, cid: CardId, to: ZoneName): string {
  return `${cardName(s, cid)} → ${ZONE_LABEL[to]}`
}

export { playerName }
