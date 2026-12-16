/**
 * Computer opponents: mulligans, land drops, greedy casting, targeting, attacks, blocks,
 * responses and answers for every decision kind. One decision per call.
 */
import type { AIProfile, CardId, Decision, DecisionAnswer, ForgeAbility, GameState, ManaColor, ParsedScript, PlayerId, PlayOption, TargetRef } from './types'
import { defOf, internal, opponents, player } from './util'
import { characteristics, faceData, hasKeyword, isCreature, parseTypeLine, powerOf, toughnessOf } from './views'
import { abilityByKey, chainKeys, chainRequirements, type ChainReq } from './targets'
import { amountBase } from './amounts'
import { costCmc, manaAbilitiesOf, potentialMana, WUBRG, commanderIdentity } from './mana'
import { scriptOf, abilityTable } from './scripts'
import { activationInfo, castInfo, castRequirements, isMainPhase } from './play'
import { getPlayable } from './playable'
import {
  attackCandidates, attackTargets, attackersAgainst, canBlockAttacker, defenderOf,
} from './combat'

export type AIAction =
  | { type: 'playLand'; cardId: CardId; face?: 0 | 1 }
  | { type: 'cast'; cardId: CardId; targets?: TargetRef[]; xValue?: number; modes?: number[]; alternative?: string; face?: 0 | 1 }
  | { type: 'activate'; cardId: CardId; abilityIndex: number; targets?: TargetRef[]; xValue?: number }

function profile(s: GameState, pid: PlayerId): AIProfile {
  return s.players.find((p) => p.id === pid)?.ai ?? { personality: 'midrange', difficulty: 'normal' }
}

let salt = 0
let saltState: object | null = null
/** Pseudo random number that does not mutate the (possibly frozen) state; deterministic per state. */
function rand(s: GameState): number {
  if (saltState !== s) {
    saltState = s
    salt = 0
  }
  salt = (salt + 1) | 0
  let t = (s.rng ^ Math.imul(salt, 0x9e3779b9) ^ Math.imul(s.nextId, 0x85ebca6b)) | 0
  t = (t + 0x6d2b79f5) | 0
  t = Math.imul(t ^ (t >>> 15), t | 1)
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

function noise(s: GameState, pid: PlayerId, amp: number): number {
  const d = profile(s, pid).difficulty
  const f = d === 'easy' ? 1 : d === 'normal' ? 0.3 : 0.05
  return (rand(s) - 0.5) * 2 * amp * f
}

const sameRef = (a: TargetRef, b: TargetRef) => a.kind === b.kind && a.id === b.id

// ------------------------------------------------------------------ valuation

export function permValue(s: GameState, cid: CardId): number {
  const c = s.cards[cid]
  if (!c) return 0
  const ch = characteristics(s, cid)
  let v: number
  if (ch.types.includes('Creature')) {
    const p = Math.max(0, ch.power ?? 0)
    const t = Math.max(0, ch.toughness ?? 0)
    v = p * 1.6 + t * 0.9 + 1
    if (ch.kw.has('flying')) v += 1.5
    if (ch.kw.has('deathtouch')) v += 1.5
    if (ch.kw.has('lifelink')) v += 1
    if (ch.kw.has('double strike')) v += p
    if (ch.kw.has('trample')) v += 0.5
    if (ch.kw.has('indestructible')) v += 2
    if (ch.kw.has('hexproof')) v += 1
    v += ch.cmc * 0.4
  } else if (ch.types.includes('Planeswalker')) v = 6 + (c.counters.loyalty ?? 0)
  else if (ch.types.includes('Land')) v = 1.5
  else v = 2 + ch.cmc * 0.8
  if (c.isCommander) v += 4
  if (c.isToken) v -= 0.5
  return v
}

/** Worth of a card not on the battlefield (hand, library, graveyard). */
function cardWorth(s: GameState, pid: PlayerId, cid: CardId): number {
  const def = defOf(s, cid)
  const tl = parseTypeLine(def.typeLine)
  if (tl.types.includes('Land')) {
    const lands = landsOfMemo(s, pid)
    return lands < 6 ? 6 - lands * 0.5 : 1
  }
  let v = 2 + Math.min(def.cmc, 8)
  if (tl.types.includes('Creature')) v += (Number(def.power) || 0) * 0.5
  return v
}

function boardValue(s: GameState, pid: PlayerId, creaturesOnly = true): number {
  let v = 0
  for (const id of s.battlefield) {
    const c = s.cards[id]
    if (c.controller !== pid) continue
    if (creaturesOnly && !isCreature(s, id)) continue
    v += permValue(s, id)
  }
  return v
}

function landsOf(s: GameState, pid: PlayerId): number {
  return s.battlefield.filter((id) => s.cards[id].controller === pid && characteristics(s, id).types.includes('Land')).length
}

let landMemo: { s: GameState; pid: PlayerId; bf: number; n: number } | null = null
/** landsOf, memoised while the same state is evaluated repeatedly (e.g. valuing every card of a library). */
function landsOfMemo(s: GameState, pid: PlayerId): number {
  if (landMemo && landMemo.s === s && landMemo.pid === pid && landMemo.bf === s.battlefield.length) return landMemo.n
  const n = landsOf(s, pid)
  landMemo = { s, pid, bf: s.battlefield.length, n }
  return n
}

// ------------------------------------------------------------------ harmful / beneficial

const HARMFUL = new Set(['Destroy', 'DealDamage', 'Tap', 'GainControl', 'Counter', 'Sacrifice', 'Discard', 'LoseLife', 'Mill', 'Debuff', 'Fight', 'Poison', 'RemoveCounter', 'SetLife'])

export function isHarmful(ab: ForgeAbility): boolean {
  const p = ab.params
  if (p.IsCurse === 'True' || /Curse|Pump\.Curse|Destroy|Remove/i.test(p.AILogic ?? '')) return ab.api !== 'Pump' || /Curse/.test(p.AILogic ?? '') || p.IsCurse === 'True'
  switch (ab.api) {
    case 'ChangeZone': {
      const origin = p.Origin ?? 'Battlefield'
      const dest = p.Destination ?? ''
      if (/Battlefield/.test(origin) && dest !== 'Battlefield') return true
      if (/Graveyard/.test(origin) && (dest === 'Exile' || dest === 'Library')) return true
      return false
    }
    case 'Pump':
      return /^-/.test(p.NumAtt ?? '') || /^-/.test(p.NumDef ?? '')
    case 'PutCounter':
      return /M1M1/.test(p.CounterType ?? '')
    case 'Attach':
      return /Curse|Pump\.Curse/.test(p.AILogic ?? '')
    default:
      return HARMFUL.has(ab.api)
  }
}

function abilityDamage(s: GameState, pid: PlayerId, sourceId: CardId, ab: ForgeAbility): number {
  const script = s.cards[sourceId] ? faceData(s, sourceId).script : null
  return amountBase(s, ab.params.NumDmg, script, { controller: pid, sourceId }, 0)
}

function scoreTarget(s: GameState, pid: PlayerId, sourceId: CardId, ab: ForgeAbility, t: TargetRef): number {
  const harmful = isHarmful(ab)
  if (t.kind === 'player') {
    const p = s.players.find((x) => x.id === t.id)
    if (!p || p.eliminated) return -100
    const opp = t.id !== pid
    if (harmful) {
      if (!opp) return -50
      let v = 6 + Math.max(0, 40 - p.life) / 4
      if (ab.api === 'DealDamage' && abilityDamage(s, pid, sourceId, ab) >= p.life) v += 50
      if (profile(s, pid).personality === 'control') v += boardValue(s, t.id) / 10
      return v
    }
    return opp ? -20 : 10
  }
  if (t.kind === 'stack') {
    const it = s.stack.find((x) => x.id === t.id)
    if (!it) return -100
    const mine = it.controller === pid
    if (harmful) return mine ? -100 : 4 + (s.cards[it.sourceId] ? defOf(s, it.sourceId).cmc : 2) * 1.5
    return mine ? 5 : -5
  }
  const c = s.cards[t.id]
  if (!c) return -100
  const mine = c.controller === pid
  if (c.zone !== 'battlefield') {
    const v = cardWorth(s, pid, t.id)
    if (ab.api === 'ChangeZone') {
      const dest = ab.params.Destination
      if (dest === 'Exile' || dest === 'Library') return c.owner === pid ? -v : v * 0.4
      return c.owner === pid ? v : dest === 'Battlefield' ? v : -v
    }
    return harmful ? (c.owner === pid ? -v : v) : c.owner === pid ? v : -v
  }
  const v = permValue(s, t.id)
  const ch = characteristics(s, t.id)
  if (harmful) {
    if (mine) return -10 - v
    let score = v
    if (ab.api === 'DealDamage' || ab.api === 'Fight') {
      const dmg = ab.api === 'Fight' ? 0 : abilityDamage(s, pid, sourceId, ab)
      if (ch.types.includes('Creature') && ab.api === 'DealDamage') {
        const lethal = (ch.toughness ?? 0) - c.damage
        score = dmg >= lethal && !ch.kw.has('indestructible') ? v * 1.3 + 3 : v * 0.1
      } else if (ch.types.includes('Planeswalker')) {
        score = (c.counters.loyalty ?? 0) <= dmg ? v + 4 : v * 0.5
      }
    }
    if (ab.api === 'Destroy' && ch.kw.has('indestructible')) score = -1
    if (ab.api === 'Tap' && c.tapped) score = -1
    if (ch.types.includes('Land') && !c.isCommander) score -= 2
    return score
  }
  if (!mine) return -10 - v
  let score = v
  if (ab.api === 'Untap' && !c.tapped) score = -1
  if (ab.api === 'Attach') {
    if (!ch.types.includes('Creature')) score -= 50
    const equipped = s.battlefield.some((id) => s.cards[id].attachedTo === t.id)
    if (equipped) score -= 2
  }
  if (ab.api === 'Pump' && s.combat) {
    const inCombat = s.combat.attackers.some((a) => a.cardId === t.id) || s.combat.blockers.some((b) => b.blockerId === t.id)
    score += inCombat ? 6 : -4
  }
  return score
}

export function aiChooseTargets(s: GameState, pid: PlayerId, sourceId: CardId, reqs: ChainReq[]): TargetRef[] {
  const out: TargetRef[] = []
  for (const r of reqs) {
    const scored = r.req.legal
      .filter((t) => !out.some((o) => sameRef(o, t)) || r.req.legal.length <= r.req.min)
      .map((t) => ({ t, v: scoreTarget(s, pid, sourceId, r.ability, t) + noise(s, pid, 3) }))
    scored.sort((a, b) => b.v - a.v)
    const picks: TargetRef[] = []
    for (const x of scored) {
      if (picks.length >= r.req.max) break
      if (x.v > 0 || picks.length < r.req.min) picks.push(x.t)
    }
    out.push(...picks)
  }
  return out
}

function bestTargetScore(s: GameState, pid: PlayerId, sourceId: CardId, reqs: ChainReq[]): number {
  let best = -100
  for (const r of reqs) for (const t of r.req.legal) best = Math.max(best, scoreTarget(s, pid, sourceId, r.ability, t))
  return best
}

export function aiChooseModes(s: GameState, pid: PlayerId, cid: CardId, script: ParsedScript | null, key: string, charm: { options: string[]; min: number; max: number }): number[] {
  const ab = abilityByKey(script, key)
  const choices = (ab?.params.Choices ?? '').split(',').map((x) => x.trim()).filter(Boolean)
  const scored = choices.map((ch, i) => {
    const k = `S:${ch}`
    const sub = abilityByKey(script, k)
    if (!sub) return { i, v: -100 }
    const reqs = chainRequirements(s, script, k, pid, cid)
    if (reqs.some((r) => r.req.min > 0 && r.req.legal.length === 0)) return { i, v: -100 }
    if (reqs.length) return { i, v: bestTargetScore(s, pid, cid, reqs) }
    return { i, v: (isHarmful(sub) ? 4 : 3) + noise(s, pid, 2) }
  })
  scored.sort((a, b) => b.v - a.v)
  const out: number[] = []
  for (const x of scored) {
    if (out.length >= charm.max) break
    if (x.v > 0 || out.length < charm.min) out.push(x.i)
  }
  if (!out.length && scored.length) out.push(scored[0].i)
  return out.sort((a, b) => a - b)
}

export function aiChooseX(_s: GameState, _pid: PlayerId, _cid: CardId, max: number): number {
  return Math.max(0, Math.min(max, 20))
}

export function aiChooseCostCards(s: GameState, pid: PlayerId, what: 'sac' | 'discard' | 'exile', options: CardId[], count: number): CardId[] {
  const val = (id: CardId) => (what === 'sac' ? permValue(s, id) : cardWorth(s, pid, id))
  return [...options].sort((a, b) => val(a) - val(b)).slice(0, count)
}

// ------------------------------------------------------------------ mulligan & discard

export function aiMulligan(s: GameState, pid: PlayerId): boolean {
  const p = player(s, pid)
  if (p.mulligans >= 2) return true
  const lands = p.hand.filter((id) => parseTypeLine(defOf(s, id).typeLine).types.includes('Land')).length
  if (profile(s, pid).difficulty === 'easy') return lands >= 1
  return lands >= 2 && lands <= 5
}

function keepScore(s: GameState, pid: PlayerId, cid: CardId, landsInHand: number): number {
  const def = defOf(s, cid)
  const isLand = parseTypeLine(def.typeLine).types.includes('Land')
  if (isLand) return landsInHand <= 3 ? 10 : landsInHand <= 4 ? 5 : 1
  return 9 - Math.min(def.cmc, 8)
}

export function aiBottom(s: GameState, pid: PlayerId, count: number): CardId[] {
  const p = player(s, pid)
  const lands = p.hand.filter((id) => parseTypeLine(defOf(s, id).typeLine).types.includes('Land')).length
  return [...p.hand].sort((a, b) => keepScore(s, pid, a, lands) - keepScore(s, pid, b, lands)).slice(0, count)
}

export function aiDiscard(s: GameState, pid: PlayerId, count: number, pool?: CardId[]): CardId[] {
  const p = player(s, pid)
  const ids = pool ?? p.hand
  const landsOnBf = landsOf(s, pid)
  const score = (id: CardId) => {
    const def = defOf(s, id)
    const isLand = parseTypeLine(def.typeLine).types.includes('Land')
    if (isLand) return landsOnBf >= 6 ? 0 : 8
    return 10 - Math.max(0, def.cmc - landsOnBf) * 2 + (def.cmc <= landsOnBf ? 2 : 0)
  }
  return [...ids].sort((a, b) => score(a) - score(b)).slice(0, count)
}

// ------------------------------------------------------------------ priority actions

function scriptApis(script: ParsedScript | null, key: string | undefined): string[] {
  if (!script || !key) return []
  return chainKeys(script, key).map((k) => abilityByKey(script, k)?.api ?? '').filter(Boolean)
}

function isRampScript(script: ParsedScript | null): boolean {
  if (!script) return false
  if (script.abilities.some((a) => a.kind === 'AB' && (a.api === 'Mana' || a.api === 'ManaReflected'))) return true
  const text = [...script.abilities.map((a) => a.raw), ...Object.values(script.svars)].join('\n')
  return /ChangeZone[^\n]*Origin\$ Library[^\n]*Destination\$ (Battlefield|Hand)[^\n]*|ChangeType\$ [^|]*Land/.test(text) && /Land/.test(text)
}

function scoreCast(s: GameState, pid: PlayerId, cid: CardId, opt: PlayOption): number {
  const info = castInfo(s, pid, cid, opt.face, opt.alternative)
  if ('error' in info) return -100
  const def = defOf(s, cid)
  const cmc = costCmc(info.cost)
  const apis = scriptApis(info.script, info.key)
  const nPlayers = s.players.filter((p) => !p.eliminated).length
  const early = s.turn <= nPlayers * 5
  let v: number
  if (info.permanent) {
    const tl = info.types
    if (info.aura) {
      const reqs = castRequirements(s, pid, cid, info)
      const best = bestTargetScore(s, pid, cid, reqs)
      if (best < 1) return -100
      v = 5 + cmc + best * 0.3
    } else if (tl.includes('Creature')) v = 10 + cmc * 1.5 + (Number(def.power) || 0) * 0.5
    else if (tl.includes('Planeswalker')) v = 14 + cmc
    else if (tl.includes('Artifact') || tl.includes('Enchantment')) v = 7 + cmc
    else v = 5 + cmc
    if (isRampScript(info.script) || (def.producedMana?.length && !tl.includes('Creature'))) v += early ? 12 : 1
    if (info.fromZone === 'command') v += 6
  } else {
    if (apis.includes('Counter')) return -100
    const main = apis[0] ?? ''
    const reqs = castRequirements(s, pid, cid, info)
    switch (main) {
      case 'Destroy':
      case 'DealDamage':
      case 'GainControl':
      case 'Fight':
      case 'Tap':
      case 'Sacrifice':
      case 'ChangeZone': {
        const ab = abilityByKey(info.script, info.key!)
        if (main === 'ChangeZone' && ab && !ab.params.ValidTgts && /Library/.test(ab.params.Origin ?? '')) {
          v = /Land/.test(ab.params.ChangeType ?? '') ? (early ? 15 : 5) : 9
          break
        }
        if (!reqs.length) {
          v = main === 'Sacrifice' ? 8 : 4
          break
        }
        const best = bestTargetScore(s, pid, cid, reqs)
        if (best < 3) return -100
        v = 8 + best
        break
      }
      case 'DestroyAll':
      case 'DamageAll':
      case 'ChangeZoneAll':
      case 'SacrificeAll': {
        const delta = opponents(s, pid).reduce((t, o) => Math.max(t, boardValue(s, o.id)), 0) - boardValue(s, pid)
        if (delta < 8) return -100
        v = 15 + delta / 2
        break
      }
      case 'Draw':
        v = 7 + cmc
        break
      case 'Token':
      case 'CopyPermanent':
        v = 9 + cmc
        break
      case 'PutCounter':
      case 'PutCounterAll':
      case 'PumpAll':
        v = s.battlefield.some((id) => s.cards[id].controller === pid && isCreature(s, id)) ? 5 + cmc : -100
        break
      case 'Pump':
      case 'Mana':
      case 'Protection':
      case 'ProtectionAll':
        return -100
      case 'GainLife':
        v = player(s, pid).life < 25 ? 4 : 1
        break
      case 'Charm':
        v = 7 + cmc
        break
      default:
        v = 4 + cmc * 0.5
    }
  }
  if (info.cost.x > 0) {
    const mx = Math.max(0, potentialMana(s, pid) - costCmc(info.cost))
    if (mx < 1) return -100
    v += mx * 1.5
  }
  if (opt.alternative === 'kicker' || opt.alternative === 'overload') v += 4
  return v + cmc * 0.3 + noise(s, pid, 4)
}

function scoreActivate(s: GameState, pid: PlayerId, cid: CardId, opt: PlayOption): number {
  const idx = opt.abilityIndex ?? 0
  const info = activationInfo(s, pid, cid, idx)
  if ('error' in info) return -100
  const ab = info.ability
  const c = s.cards[cid]
  if (!info.loyalty && (c.abilityUses?.[idx] ?? 0) >= 1) return -100
  const myTurn = s.activePlayerId === pid
  if (ab.raw.startsWith('synthetic:equip')) {
    if (c.attachedTo && s.cards[c.attachedTo]?.zone === 'battlefield' && s.cards[c.attachedTo].controller === pid) return -100
    const creatures = s.battlefield.filter((id) => s.cards[id].controller === pid && isCreature(s, id))
    return creatures.length ? 7 : -100
  }
  if (ab.raw.startsWith('synthetic:cycling')) {
    const lands = landsOf(s, pid)
    const isLand = parseTypeLine(defOf(s, cid).typeLine).types.includes('Land')
    return (isLand && lands >= 6) || (!isLand && defOf(s, cid).cmc > lands + 3) ? 3 : -100
  }
  const reqs = chainRequirements(s, info.script, info.key, pid, cid)
  if (reqs.some((r) => r.req.min > 0 && r.req.legal.length === 0)) return -100
  const best = reqs.length ? bestTargetScore(s, pid, cid, reqs) : 0
  if (info.loyalty) {
    const delta = info.cost.counters.find((x) => x.type === 'loyalty')?.delta ?? 0
    if (delta > 0) return 9 + (reqs.length ? Math.max(0, best) * 0.2 : 0)
    if ((c.counters.loyalty ?? 0) + delta <= 0) return -100
    if (reqs.length && best < 3) return -100
    return delta === 0 ? 8 : 7 + Math.max(0, best) * 0.3
  }
  const ctype = characteristics(s, cid)
  let v: number
  switch (ab.api) {
    case 'Draw':
      v = 5
      break
    case 'Token':
      v = 6
      break
    case 'PutCounter':
      v = reqs.length ? (best > 0 ? 5 : -100) : 5
      break
    case 'DealDamage':
    case 'Destroy':
    case 'Tap':
      v = reqs.length ? (best >= 3 ? 6 + best : -100) : -100
      break
    case 'ChangeZone':
      if (/Library/.test(ab.params.Origin ?? '') && /Land/.test(ab.params.ChangeType ?? '')) v = myTurn ? 12 : -100
      else if (reqs.length) v = best >= 3 ? 5 + best : -100
      else v = -100
      break
    case 'GainLife':
      v = player(s, pid).life < 20 ? 2 : -100
      break
    case 'Scry':
    case 'Surveil':
      v = 2
      break
    case 'Mill':
      v = reqs.length && best > 0 ? 2 : -100
      break
    default:
      v = -100
  }
  if (v < 0) return v
  if (info.cost.sacrificeSelf && !c.isToken && !ctype.types.includes('Land')) v -= 4
  if (info.cost.tap && ctype.types.includes('Creature') && myTurn && s.step === 'main1') v -= 3
  if (info.cost.payLife && player(s, pid).life - info.cost.payLife < 10) v -= 6
  return v + noise(s, pid, 2)
}

function scoreLand(s: GameState, pid: PlayerId, cid: CardId, face: 0 | 1): number {
  const def = defOf(s, cid)
  const ident = commanderIdentity(s, pid)
  const have = new Set<ManaColor>()
  for (const id of s.battlefield) {
    if (s.cards[id].controller !== pid) continue
    for (const a of manaAbilitiesOf(s, id)) for (const u of a.units) for (const col of u) have.add(col)
  }
  const produced = new Set<string>(def.producedMana ?? [])
  const tl = face === 1 && def.back ? def.back.typeLine : def.typeLine
  for (const [t, col] of [['Plains', 'W'], ['Island', 'U'], ['Swamp', 'B'], ['Mountain', 'R'], ['Forest', 'G']]) if (tl.includes(t)) produced.add(col)
  let v = 1
  for (const col of produced) if (ident.includes(col as ManaColor) && !have.has(col as ManaColor)) v += 3
  const script = scriptOf(def, face)
  if (script?.replacements.some((r) => r.Event === 'Moved' && /Tap/.test(script.svars[r.ReplaceWith ?? ''] ?? ''))) v -= 1
  if (def.layout === 'modal_dfc' && face === 0 && def.back) v -= 2
  return v + noise(s, pid, 0.5)
}

function stackThreat(s: GameState, pid: PlayerId): number {
  const top = s.stack[s.stack.length - 1]
  if (!top || top.controller === pid) return 0
  let v = 0
  if (top.kind === 'spell' && s.cards[top.sourceId]) {
    const def = defOf(s, top.sourceId)
    v += def.cmc
    const script = scriptOf(def, ((top.ctx ?? {}) as { face?: 0 | 1 }).face ?? 0)
    const apis = scriptApis(script, ((top.ctx ?? {}) as { key?: string }).key)
    if (apis.some((a) => ['DestroyAll', 'DamageAll', 'ChangeZoneAll', 'SacrificeAll'].includes(a)) && boardValue(s, pid) > 8) v += 10
    if (s.cards[top.sourceId].isCommander) v += 2
  } else v += 2
  for (const t of top.targets) {
    if (t.kind === 'player' && t.id === pid) v += 3
    if (t.kind === 'card' && s.cards[t.id]?.controller === pid) v += 3 + permValue(s, t.id) / 3
  }
  return v
}

/** The AI's action while holding priority, or null to pass. */
export function aiPriorityAction(s: GameState, pid: PlayerId): AIAction | null {
  const ii = internal(s)
  if (ii.windowActions >= 8) return null
  if ((ii.aiActionsThisTurn?.[pid] ?? 0) >= 30) return null
  const prof = profile(s, pid)
  const myTurn = s.activePlayerId === pid
  const playable = getPlayable(s, pid)
  const entries = Object.entries(playable)
  if (!entries.length) return null

  // responses
  if (s.stack.length) {
    if (prof.difficulty === 'easy') return null
    const top = s.stack[s.stack.length - 1]
    if (top.controller === pid) return null
    const threat = stackThreat(s, pid)
    if (threat < (prof.difficulty === 'hard' ? 4 : 5)) return null
    for (const [cid, opts] of entries) {
      for (const o of opts) {
        if (o.kind !== 'cast') continue
        const info = castInfo(s, pid, cid, o.face, o.alternative)
        if ('error' in info || !info.key) continue
        const ab = abilityByKey(info.script, info.key)
        if (ab?.api !== 'Counter') continue
        const req = o.requirements?.[0]
        if (req && req.legal.some((t) => t.kind === 'stack' && t.id === top.id)) return { type: 'cast', cardId: cid, targets: [{ kind: 'stack', id: top.id }], face: o.face, alternative: o.alternative }
      }
    }
    return null
  }

  if (myTurn && isMainPhase(s)) {
    // land drop
    let bestLand: { cid: CardId; face: 0 | 1; v: number } | null = null
    for (const [cid, opts] of entries) {
      for (const o of opts) {
        if (o.kind !== 'land') continue
        const v = scoreLand(s, pid, cid, o.face ?? 0)
        if (!bestLand || v > bestLand.v) bestLand = { cid, face: o.face ?? 0, v }
      }
    }
    if (bestLand) return { type: 'playLand', cardId: bestLand.cid, face: bestLand.face }
    let best: { a: AIAction; v: number } | null = null
    for (const [cid, opts] of entries) {
      for (const o of opts) {
        let v = -100
        let a: AIAction | null = null
        if (o.kind === 'cast') {
          if (prof.difficulty === 'easy' && rand(s) < 0.2) continue
          v = scoreCast(s, pid, cid, o)
          a = { type: 'cast', cardId: cid, face: o.face, alternative: o.alternative }
        } else if (o.kind === 'activate') {
          v = scoreActivate(s, pid, cid, o)
          a = { type: 'activate', cardId: cid, abilityIndex: o.abilityIndex ?? 0 }
        }
        if (a && v > 0 && (!best || v > best.v)) best = { a, v }
      }
    }
    return best?.a ?? null
  }

  // opponent's end step: flash creatures, instant removal, instant draw
  if (!myTurn && s.step === 'end' && prof.difficulty !== 'easy') {
    let best: { a: AIAction; v: number } | null = null
    for (const [cid, opts] of entries) {
      for (const o of opts) {
        let v = -100
        let a: AIAction | null = null
        if (o.kind === 'cast') {
          v = scoreCast(s, pid, cid, o)
          a = { type: 'cast', cardId: cid, face: o.face, alternative: o.alternative }
        } else if (o.kind === 'activate') {
          v = scoreActivate(s, pid, cid, o)
          a = { type: 'activate', cardId: cid, abilityIndex: o.abilityIndex ?? 0 }
        }
        if (a && v > 6 && (!best || v > best.v)) best = { a, v }
      }
    }
    return best?.a ?? null
  }
  return null
}

// ------------------------------------------------------------------ combat

function couldBlock(s: GameState, blockerId: CardId, attackerId: CardId): boolean {
  const b = s.cards[blockerId]
  if (!b || b.zone !== 'battlefield' || !isCreature(s, blockerId)) return false
  const a = characteristics(s, attackerId)
  const bc = characteristics(s, blockerId)
  if (bc.kw.has('cantblock')) return false
  if (a.kw.has('unblockable')) return false
  if (a.kw.has('flying') && !bc.kw.has('flying') && !bc.kw.has('reach')) return false
  return true
}

function attackRisky(s: GameState, attackerId: CardId, defender: PlayerId): boolean {
  const ap = powerOf(s, attackerId)
  const at = toughnessOf(s, attackerId)
  const aFirst = hasKeyword(s, attackerId, 'first strike') || hasKeyword(s, attackerId, 'double strike')
  for (const id of s.battlefield) {
    const c = s.cards[id]
    if (c.controller !== defender || c.tapped) continue
    if (!couldBlock(s, id, attackerId)) continue
    const bp = powerOf(s, id)
    const bt = toughnessOf(s, id)
    const kills = bp >= at || hasKeyword(s, id, 'deathtouch')
    const survives = bt > ap && !hasKeyword(s, attackerId, 'deathtouch')
    if (kills && (survives || !aFirst) && hasKeyword(s, attackerId, 'indestructible') === false) {
      if (survives) return true
      // trade: risky only if our attacker is worth more
      if (permValue(s, attackerId) > permValue(s, id) + 1) return true
    }
  }
  return false
}

function evasive(s: GameState, attackerId: CardId, defender: PlayerId): boolean {
  return !s.battlefield.some((id) => s.cards[id].controller === defender && !s.cards[id].tapped && couldBlock(s, id, attackerId))
}

export function aiAttackers(s: GameState, pid: PlayerId): { cardId: CardId; target: TargetRef }[] {
  const cands = attackCandidates(s).filter((id) => s.cards[id].controller === pid)
  if (!cands.length) return []
  const prof = profile(s, pid)
  const opps = opponents(s, pid)
  if (!opps.length) return []
  const me = player(s, pid)
  // defender preference
  const pref = (oid: PlayerId): number => {
    const o = player(s, oid)
    const threat = boardValue(s, oid) + (o.commanderIds.some((c) => s.cards[c]?.zone === 'battlefield') ? 5 : 0)
    switch (prof.personality) {
      case 'aggro':
        return -o.life
      case 'control':
        return threat
      case 'chaos':
        return rand(s) * 100
      default:
        return threat * 0.5 - o.life * 0.5
    }
  }
  const ordered = [...opps].sort((a, b) => pref(b.id) - pref(a.id))
  // lethal check per opponent (evasive damage)
  for (const o of ordered) {
    let dmg = 0
    for (const id of cands) if (evasive(s, id, o.id)) dmg += powerOf(s, id)
    if (dmg >= o.life) return cands.map((id) => ({ cardId: id, target: { kind: 'player' as const, id: o.id } }))
  }
  // go-wide alpha strike: even if every untapped potential blocker blocks one of our biggest attackers,
  // the rest is lethal
  const potentialBlockers = (oid: PlayerId) => s.battlefield.filter((id) => s.cards[id].controller === oid && blockerOk(s, id)).length
  const byPower = cands.map((id) => Math.max(0, powerOf(s, id))).sort((a, b) => a - b)
  const blockersOf = new Map<PlayerId, number>()
  for (const o of ordered) {
    const b = potentialBlockers(o.id)
    blockersOf.set(o.id, b)
    const unblocked = byPower.slice(0, Math.max(0, byPower.length - b)).reduce((x, y) => x + y, 0)
    if (unblocked >= o.life && unblocked > 0) return cands.map((id) => ({ cardId: id, target: { kind: 'player' as const, id: o.id } }))
  }
  // keep back defenders when in danger
  const maxOppPower = Math.max(0, ...opps.map((o) => s.battlefield.filter((id) => s.cards[id].controller === o.id && isCreature(s, id)).reduce((t, id) => t + Math.max(0, powerOf(s, id)), 0)))
  const danger = prof.difficulty !== 'easy' && prof.personality !== 'aggro' && me.life - maxOppPower <= 6
  const out: { cardId: CardId; target: TargetRef }[] = []
  const sortedCands = [...cands].sort((a, b) => toughnessOf(s, b) - toughnessOf(s, a))
  let keptBack = 0
  for (const id of sortedCands) {
    if (powerOf(s, id) <= 0) continue
    if (danger && keptBack < Math.ceil(cands.length / 2) && !hasKeyword(s, id, 'vigilance')) {
      keptBack++
      continue
    }
    let chosen: TargetRef | null = null
    const targetsLegal = attackTargets(s, id)
    // planeswalkers we can kill
    if (prof.personality !== 'aggro') {
      for (const t of targetsLegal) {
        if (t.kind !== 'card') continue
        const pw = s.cards[t.id]
        if ((pw.counters.loyalty ?? 99) <= powerOf(s, id) && !attackRisky(s, id, pw.controller)) {
          chosen = t
          break
        }
      }
    }
    if (!chosen) {
      for (const o of ordered) {
        // swarm: far more attackers than blockers – losing a few small creatures is fine
        const swarm = cands.length >= 2 * (blockersOf.get(o.id) ?? 0) + 3 && permValue(s, id) < 6
        const risky = !swarm && attackRisky(s, id, o.id)
        let go: boolean
        switch (prof.personality) {
          case 'aggro':
            go = !risky || powerOf(s, id) >= 3 || rand(s) < 0.4
            break
          case 'control':
            go = !risky && (evasive(s, id, o.id) || rand(s) < 0.5)
            break
          case 'chaos':
            go = rand(s) < 0.6
            break
          default:
            go = !risky
        }
        if (go) {
          chosen = { kind: 'player', id: o.id }
          break
        }
      }
    }
    if (chosen) out.push({ cardId: id, target: chosen })
  }
  return out
}

export function aiBlockers(s: GameState, pid: PlayerId): { blockerId: CardId; attackerId: CardId }[] {
  if (!s.combat) return []
  const me = player(s, pid)
  const attackers = attackersAgainst(s, pid)
  const myBlockers = s.battlefield.filter((id) => s.cards[id].controller === pid && blockerOk(s, id))
  if (!attackers.length || !myBlockers.length) return []
  const prof = profile(s, pid)
  const used = new Set<CardId>()
  const blocks: { blockerId: CardId; attackerId: CardId }[] = []
  const blockedAttackers = new Set<CardId>()
  const atkSorted = [...attackers].sort((a, b) => permValue(s, b) - permValue(s, a))
  // good blocks: kill & survive
  for (const aid of atkSorted) {
    if (hasKeyword(s, aid, 'menace')) continue
    const ap = powerOf(s, aid)
    const at = toughnessOf(s, aid)
    const aDeath = hasKeyword(s, aid, 'deathtouch')
    const aFirst = hasKeyword(s, aid, 'first strike') || hasKeyword(s, aid, 'double strike')
    let best: CardId | null = null
    let bestV = -Infinity
    for (const bid of myBlockers) {
      if (used.has(bid) || !canBlockAttacker(s, bid, aid)) continue
      const bp = powerOf(s, bid)
      const bt = toughnessOf(s, bid)
      const kills = (bp >= at || hasKeyword(s, bid, 'deathtouch')) && !hasKeyword(s, aid, 'indestructible')
      const survives = bt > ap && !aDeath
      let v = -Infinity
      if (survives && (kills || prof.personality === 'control')) v = 10 + (kills ? permValue(s, aid) : 0) - permValue(s, bid) * 0.1
      else if (kills && !aFirst && prof.difficulty !== 'easy' && permValue(s, aid) >= permValue(s, bid) + 0.5) v = permValue(s, aid) - permValue(s, bid)
      else if (survives) v = 1
      if (v > bestV) {
        bestV = v
        best = bid
      }
    }
    if (best && bestV > 0) {
      used.add(best)
      blockedAttackers.add(aid)
      blocks.push({ blockerId: best, attackerId: aid })
    }
  }
  // survival: chump block if the incoming damage is lethal
  const incoming = () => {
    let dmg = 0
    let cmd = false
    for (const aid of attackers) {
      if (blockedAttackers.has(aid)) continue
      const a = s.combat!.attackers.find((x) => x.cardId === aid)
      if (!a || a.target.kind !== 'player') continue
      const p = Math.max(0, powerOf(s, aid))
      dmg += p
      if (s.cards[aid].isCommander && (me.commanderDamage[aid] ?? 0) + p >= s.rules.commanderDamageLimit) cmd = true
    }
    return { dmg, cmd }
  }
  let guard = 0
  while (guard++ < 20) {
    const { dmg, cmd } = incoming()
    if (dmg < me.life && !cmd) break
    const target = atkSorted.find((aid) => !blockedAttackers.has(aid) && !hasKeyword(s, aid, 'menace') && myBlockers.some((b) => !used.has(b) && canBlockAttacker(s, b, aid)))
    if (!target) {
      // menace: try double block
      const men = atkSorted.find((aid) => !blockedAttackers.has(aid) && myBlockers.filter((b) => !used.has(b) && canBlockAttacker(s, b, aid)).length >= 2)
      if (!men) break
      const two = myBlockers.filter((b) => !used.has(b) && canBlockAttacker(s, b, men)).sort((a, b) => permValue(s, a) - permValue(s, b)).slice(0, 2)
      for (const b of two) {
        used.add(b)
        blocks.push({ blockerId: b, attackerId: men })
      }
      blockedAttackers.add(men)
      continue
    }
    const chump = myBlockers.filter((b) => !used.has(b) && canBlockAttacker(s, b, target)).sort((a, b) => permValue(s, a) - permValue(s, b))[0]
    used.add(chump)
    blockedAttackers.add(target)
    blocks.push({ blockerId: chump, attackerId: target })
  }
  return blocks
}

function blockerOk(s: GameState, id: CardId): boolean {
  const c = s.cards[id]
  return !!c && c.zone === 'battlefield' && !c.tapped && isCreature(s, id) && !characteristics(s, id).kw.has('cantblock')
}

// ------------------------------------------------------------------ decisions

function bestColor(s: GameState, pid: PlayerId, options: ManaColor[]): ManaColor {
  const ident = commanderIdentity(s, pid)
  const counts: Record<string, number> = {}
  for (const id of player(s, pid).hand) {
    const cost = defOf(s, id).manaCost ?? ''
    for (const col of WUBRG) counts[col] = (counts[col] ?? 0) + (cost.split(`{${col}}`).length - 1)
  }
  const sorted = [...options].sort((a, b) => (counts[b] ?? 0) + (ident.includes(b) ? 1 : 0) - ((counts[a] ?? 0) + (ident.includes(a) ? 1 : 0)))
  return sorted[0] ?? options[0] ?? 'C'
}

function chooseCardsFor(s: GameState, pid: PlayerId, d: Extract<Decision, { kind: 'chooseCards' }>): CardId[] {
  const ids = d.cardIds
  const purpose = d.purpose ?? 'other'
  const ownerOf = (id: CardId) => s.cards[id]?.controller ?? s.cards[id]?.owner
  const worth = (id: CardId) => (s.cards[id]?.zone === 'battlefield' ? permValue(s, id) : cardWorth(s, pid, id))
  let n: number
  let sorted: CardId[]
  switch (purpose) {
    case 'discard':
      return aiDiscard(s, pid, d.min, ids)
    case 'putBack':
      return aiDiscard(s, pid, d.min, ids)
    case 'sacrifice':
      n = d.min
      sorted = [...ids].sort((a, b) => worth(a) - worth(b))
      break
    case 'destroy':
    case 'exile':
      n = Math.max(d.min, 1)
      sorted = [...ids].sort((a, b) => (ownerOf(b) !== pid ? worth(b) : -worth(b)) - (ownerOf(a) !== pid ? worth(a) : -worth(a)))
      break
    case 'search': {
      n = d.max
      const lands = ids.filter((id) => parseTypeLine(defOf(s, id).typeLine).types.includes('Land'))
      if (lands.length === ids.length) {
        const ident = commanderIdentity(s, pid)
        const have = new Set<string>()
        for (const id of s.battlefield) if (s.cards[id].controller === pid) for (const a of manaAbilitiesOf(s, id)) for (const u of a.units) for (const c of u) have.add(c)
        const val = (id: CardId) => {
          const tl = defOf(s, id).typeLine
          let v = 0
          for (const [t, col] of [['Plains', 'W'], ['Island', 'U'], ['Swamp', 'B'], ['Mountain', 'R'], ['Forest', 'G']] as const) if (tl.includes(t) && ident.includes(col) && !have.has(col)) v += 3
          return v + rand(s)
        }
        sorted = [...ids].sort((a, b) => val(b) - val(a))
      } else sorted = [...ids].sort((a, b) => worth(b) - worth(a))
      break
    }
    default:
      n = d.max
      sorted = [...ids].sort((a, b) => worth(b) - worth(a))
  }
  return sorted.slice(0, Math.max(d.min, Math.min(n, d.max)))
}

/** Answer any decision for an AI player. */
export function aiAnswer(s: GameState, d: Decision, ctx?: { sourceId?: CardId; api?: string; controller?: PlayerId; params?: Record<string, string> }): DecisionAnswer {
  const pid = d.playerId
  try {
    switch (d.kind) {
      case 'mulligan':
        return { kind: 'mulligan', keep: aiMulligan(s, pid) }
      case 'mulliganBottom':
        return { kind: 'cards', cardIds: aiBottom(s, pid, d.count) }
      case 'declareAttackers':
        return { kind: 'attackers', attackers: aiAttackers(s, pid) }
      case 'declareBlockers':
        return { kind: 'blockers', blocks: aiBlockers(s, pid) }
      case 'chooseTargets': {
        const out: TargetRef[] = []
        for (const r of d.requirements) {
          const fake: ForgeAbility = { kind: 'DB', api: ctx?.api ?? 'Unknown', params: ctx?.params ?? {}, raw: '' }
          const scored = r.legal.filter((t) => !out.some((o) => sameRef(o, t))).map((t) => ({ t, v: scoreTarget(s, pid, d.sourceCardId ?? '', fake, t) }))
          scored.sort((a, b) => b.v - a.v)
          out.push(...scored.slice(0, Math.max(r.min, Math.min(r.max, scored.filter((x) => x.v > 0).length))).map((x) => x.t))
        }
        return { kind: 'targets', targets: out }
      }
      case 'chooseCards':
        return { kind: 'cards', cardIds: chooseCardsFor(s, pid, d) }
      case 'chooseMode':
        return { kind: 'modes', indices: Array.from({ length: Math.max(1, d.min) }, (_, i) => i).slice(0, Math.max(1, d.max)) }
      case 'chooseNumber':
        return { kind: 'number', value: d.max }
      case 'chooseColor':
        return { kind: 'color', color: bestColor(s, pid, d.options) }
      case 'chooseOption':
        return { kind: 'option', index: 0 }
      case 'yesNo': {
        if (/zahlen/i.test(d.prompt)) {
          // unless costs: pay when it protects us (our spell / our stuff) and we can afford it
          const p = player(s, pid)
          return { kind: 'yesNo', yes: p.life > 8 }
        }
        return { kind: 'yesNo', yes: true }
      }
      case 'scry': {
        const lands = landsOf(s, pid)
        const top: CardId[] = []
        const bottom: CardId[] = []
        for (const id of d.cardIds) {
          const def = defOf(s, id)
          const isLand = parseTypeLine(def.typeLine).types.includes('Land')
          const keep = isLand ? lands < 6 : def.cmc <= lands + 2
          ;(keep ? top : bottom).push(id)
        }
        return { kind: 'scry', top, bottom }
      }
      case 'orderCards':
        return { kind: 'cards', cardIds: d.cardIds }
      case 'orderItems':
        return { kind: 'modes', indices: d.items.map((_, i) => i) }
      case 'discard':
        return { kind: 'cards', cardIds: aiDiscard(s, pid, d.count) }
      case 'priority':
        return { kind: 'yesNo', yes: false }
    }
  } catch (e) {
    console.warn('[ai] answer failed', e)
  }
  return { kind: 'yesNo', yes: false }
}

export { abilityTable, attackTargets, defenderOf }
