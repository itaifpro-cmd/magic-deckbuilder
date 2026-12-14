/**
 * Matcher for Forge "Valid" filter expressions, e.g.
 *   Creature.nonLand+YouCtrl, Permanent.nonLand+YouDontCtrl, Artifact,Enchantment,
 *   Creature.powerGE4, Card.cmcLE3, Land.Basic, Card.Self, Vampire.Other+YouCtrl, Any, Player, Opponent
 * Comma = OR between alternatives, `+` = AND between properties.
 */
import type { CardId, GameState, PlayerId, TargetRef } from './types'
import { characteristics } from './views'
import { amountBase } from './amounts'
import { scriptOf } from './scripts'
import { defOf } from './util'

export interface FilterCtx {
  /** "You" */
  controller: PlayerId
  /** source object for Self/Other/EquippedBy … */
  sourceId?: CardId
  remembered?: CardId[]
  /** use base characteristics (no statics) */
  base?: boolean
  xPaid?: number
  /** players targeted by the current ability (TargetedPlayerCtrl) */
  targetedPlayers?: PlayerId[]
  triggeredCardId?: CardId
  /** Trigger matching: unknown player conditions do not match (instead of matching everyone). */
  strict?: boolean
}

export const unknownFilterProps = new Map<string, number>()

const CARD_TYPES = new Set(['Creature', 'Artifact', 'Enchantment', 'Land', 'Planeswalker', 'Instant', 'Sorcery', 'Battle', 'Kindred', 'Tribal'])
const COLOR_PROP: Record<string, string> = { White: 'W', Blue: 'U', Black: 'B', Red: 'R', Green: 'G' }
const PLAYER_BASES = new Set(['Player', 'Opponent', 'You'])

function hasType(s: GameState, cid: CardId, t: string, base: boolean): boolean {
  const ch = characteristics(s, cid, base)
  if (t === 'Card' || t === 'Spell' || t === 'Object') return true
  if (t === 'Permanent') {
    if (s.cards[cid].zone === 'battlefield') return true
    return ch.types.some((x) => x !== 'Instant' && x !== 'Sorcery')
  }
  if (t === 'Token') return !!s.cards[cid].isToken
  if (t === 'Historic') return ch.supertypes.includes('Legendary') || ch.types.includes('Artifact') || ch.subtypes.includes('Saga')
  return ch.types.includes(t) || ch.subtypes.includes(t) || ch.supertypes.includes(t)
}

function numVal(s: GameState, v: string, ctx: FilterCtx): number {
  if (/^-?\d+$/.test(v)) return Number(v)
  if (v === 'X' && ctx.xPaid !== undefined) return ctx.xPaid
  const src = ctx.sourceId ? s.cards[ctx.sourceId] : undefined
  const script = src ? scriptOf(defOf(s, ctx.sourceId!), src.transformed ? 1 : 0) : null
  return amountBase(s, v, script, ctx, 0)
}

function cmpProp(s: GameState, actual: number, rest: string, ctx: FilterCtx): boolean {
  const m = rest.match(/^(GE|LE|GT|LT|EQ|NE)(.+)$/)
  if (!m) return true
  const n = numVal(s, m[2], ctx)
  switch (m[1]) {
    case 'GE': return actual >= n
    case 'LE': return actual <= n
    case 'GT': return actual > n
    case 'LT': return actual < n
    case 'EQ': return actual === n
    case 'NE': return actual !== n
  }
  return true
}

function cardProp(s: GameState, cid: CardId, prop: string, ctx: FilterCtx): boolean {
  const c = s.cards[cid]
  const base = !!ctx.base
  switch (prop) {
    case 'YouCtrl': return c.controller === ctx.controller
    case 'YouDontCtrl':
    case 'OppCtrl': return c.controller !== ctx.controller
    case 'YouOwn': return c.owner === ctx.controller
    case 'YouDontOwn':
    case 'OppOwn': return c.owner !== ctx.controller
    case 'Other': return cid !== ctx.sourceId
    case 'Self':
    case 'StrictlySelf': return cid === ctx.sourceId
    case 'tapped': return c.tapped
    case 'untapped': return !c.tapped
    case 'token': return !!c.isToken
    case 'attacking': return !!s.combat?.attackers.some((a) => a.cardId === cid)
    case 'blocking': return !!s.combat?.blockers.some((b) => b.blockerId === cid)
    case 'blocked': return !!s.combat?.blockers.some((b) => b.attackerId === cid)
    case 'unblocked': return !!s.combat?.attackers.some((a) => a.cardId === cid) && !s.combat?.blockers.some((b) => b.attackerId === cid)
    case 'Basic':
    case 'Legendary':
    case 'Snow': return characteristics(s, cid, base).supertypes.includes(prop)
    case 'Colorless': return characteristics(s, cid, base).colors.length === 0
    case 'Multicolor': return characteristics(s, cid, base).colors.length > 1
    case 'MonoColor': return characteristics(s, cid, base).colors.length === 1
    case 'IsRemembered': return !!ctx.remembered?.includes(cid)
    case 'IsCommander':
    case 'Commander': return !!c.isCommander
    case 'EquippedBy':
    case 'EnchantedBy':
    case 'AttachedBy': return !!ctx.sourceId && s.cards[ctx.sourceId]?.attachedTo === cid
    case 'Equipped':
    case 'Enchanted': return s.battlefield.some((id) => s.cards[id].attachedTo === cid)
    case 'TargetedPlayerCtrl': return !!ctx.targetedPlayers?.includes(c.controller)
    case 'IsTriggered':
    case 'TriggeredCard': return cid === ctx.triggeredCardId
    case 'faceDown': return !!c.faceDown
    case 'faceUp': return !c.faceDown
    case 'nonToken': return !c.isToken
    case 'Permanent': return hasType(s, cid, 'Permanent', base)
    case 'Card': return true
    case 'TopLibrary': return s.players.find((p) => p.id === c.owner)?.library[0] === cid
    case 'EnchantedController': {
      // "enchanted player" / controller of the enchanted permanent – for card filters: controlled by that player
      const host = ctx.sourceId ? s.cards[ctx.sourceId]?.attachedTo : undefined
      return !!host && !!s.cards[host] && c.controller === s.cards[host].controller
    }
    case 'MultiColor': return characteristics(s, cid, base).colors.length > 1
    case 'equipped':
    case 'enchanted': return s.battlefield.some((id) => s.cards[id].attachedTo === cid && (prop === 'enchanted' ? hasType(s, id, 'Aura', base) : hasType(s, id, 'Equipment', base)))
    case 'HasCounters': return Object.values(c.counters).some((n) => n > 0)
    case 'kicked': return !!c.cast?.kicked
    case 'wasCast': return !!c.cast
    case 'wasNotCast': return !c.cast
    case 'wasCastByYou': return c.cast?.by === ctx.controller
    case 'wasCastFromHand': return c.cast?.from === 'hand'
    case 'wasCastFromYourHand':
    case 'wasCastFromYourHandByYou': return c.cast?.from === 'hand' && c.cast.by === ctx.controller
    case 'wasCastFromTheirHand': return c.cast?.from === 'hand' && c.cast.by === c.owner
    case 'wasCastFromExile': return c.cast?.from === 'exile'
    case 'wasCastFromGraveyard': return c.cast?.from === 'graveyard'
    case 'wasCastFromYourGraveyard':
    case 'wasCastFromYourGraveyardByYou': return c.cast?.from === 'graveyard' && c.cast.by === ctx.controller
    case 'wasCastFromCommand': return c.cast?.from === 'command'
    case 'ChosenType': {
      const t = ctx.sourceId ? s.cards[ctx.sourceId]?.chosenType : undefined
      return !!t && hasType(s, cid, t, base)
    }
  }
  if (prop.startsWith('!')) return !cardProp(s, cid, prop.slice(1), ctx)
  if (prop.startsWith('inZone')) return c.zone === prop.slice(6).toLowerCase()
  if (prop.startsWith('inRealZone')) return c.zone === prop.slice(10).toLowerCase()
  if (prop.startsWith('sharesCreatureTypeWith')) {
    const arg = prop.slice('sharesCreatureTypeWith'.length).trim()
    const other = !arg || arg === 'Self' ? ctx.sourceId : /Triggered/.test(arg) ? ctx.triggeredCardId : arg === 'Remembered' ? ctx.remembered?.[0] : ctx.sourceId
    if (!other || !s.cards[other] || other === cid) return false
    const mine = characteristics(s, cid, base)
    const theirs = characteristics(s, other, base)
    if (!mine.types.includes('Creature') && !mine.types.includes('Kindred')) return false
    return mine.subtypes.some((t) => theirs.subtypes.includes(t))
  }
  if (COLOR_PROP[prop]) return characteristics(s, cid, base).colors.includes(COLOR_PROP[prop])
  if (prop.startsWith('non')) {
    const neg = prop.slice(3)
    if (COLOR_PROP[neg]) return !characteristics(s, cid, base).colors.includes(COLOR_PROP[neg])
    if (neg === 'Token') return !c.isToken
    if (neg === 'Commander') return !c.isCommander
    return !hasType(s, cid, neg, base)
  }
  let m: RegExpMatchArray | null
  if ((m = prop.match(/^power(.+)$/))) return cmpProp(s, characteristics(s, cid, base).power ?? 0, m[1], ctx)
  if ((m = prop.match(/^toughness(.+)$/))) return cmpProp(s, characteristics(s, cid, base).toughness ?? 0, m[1], ctx)
  if ((m = prop.match(/^cmc(.+)$/))) return cmpProp(s, defOf(s, cid).cmc, m[1], ctx)
  if ((m = prop.match(/^with(?:out)?(.+)$/))) {
    const has = characteristics(s, cid, base).kw.has(m[1].replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase())
    return prop.startsWith('without') ? !has : has
  }
  if ((m = prop.match(/^counters_(GE|LE|EQ|GT|LT)(\d+)_(\w+)$/))) {
    const key = m[3] === 'P1P1' ? '+1/+1' : m[3] === 'M1M1' ? '-1/-1' : m[3].toLowerCase()
    return cmpProp(s, c.counters[key] ?? 0, `${m[1]}${m[2]}`, ctx)
  }
  if (CARD_TYPES.has(prop) || /^[A-Z][a-z]+$/.test(prop)) return hasType(s, cid, prop, base)
  unknownFilterProps.set(prop, (unknownFilterProps.get(prop) ?? 0) + 1)
  // triggers: an unknown condition must not make the trigger fire for everything
  return !ctx.strict
}

type ParsedAlt = { baseType: string; props: string[] }
const filterCache = new Map<string, ParsedAlt[]>()

function parseFilter(filter: string): ParsedAlt[] {
  let hit = filterCache.get(filter)
  if (!hit) {
    hit = filter.split(',').map((x) => x.trim()).filter(Boolean).map((alt) => {
      const dot = alt.indexOf('.')
      return { baseType: dot >= 0 ? alt.slice(0, dot) : alt, props: dot >= 0 ? alt.slice(dot + 1).split('+').filter(Boolean) : [] }
    })
    if (filterCache.size > 5000) filterCache.clear()
    filterCache.set(filter, hit)
  }
  return hit
}

function matchCardAlt(s: GameState, cid: CardId, alt: ParsedAlt, ctx: FilterCtx): boolean {
  const { baseType, props } = alt
  if (PLAYER_BASES.has(baseType)) return false
  if (baseType === 'Any') {
    if (!(hasType(s, cid, 'Creature', !!ctx.base) || hasType(s, cid, 'Planeswalker', !!ctx.base) || hasType(s, cid, 'Battle', !!ctx.base))) return false
  } else if (baseType && !hasType(s, cid, baseType, !!ctx.base)) {
    // base may also be a property (e.g. "nonLand")
    if (!cardProp(s, cid, baseType, ctx)) return false
  }
  for (const p of props) if (!cardProp(s, cid, p, ctx)) return false
  return true
}

export function matchCard(s: GameState, cid: CardId, filter: string | undefined, ctx: FilterCtx): boolean {
  if (!filter) return true
  if (!s.cards[cid]) return false
  for (const alt of parseFilter(filter)) if (matchCardAlt(s, cid, alt, ctx)) return true
  return false
}

function playerProp(s: GameState, pid: PlayerId, pr: string, ctx: FilterCtx): boolean {
  switch (pr) {
    case 'Opponent':
    case 'nonYou':
    case 'Other': return pid !== ctx.controller
    case 'You': return pid === ctx.controller
    case 'Active': return pid === s.activePlayerId
    case '!Active':
    case 'nonActive': return pid !== s.activePlayerId
    case 'EnchantedController':
    case 'EquippedController': {
      const host = ctx.sourceId ? s.cards[ctx.sourceId]?.attachedTo : undefined
      return !!host && s.cards[host]?.controller === pid
    }
    case 'IsRemembered': return false
  }
  // Unknown player conditions (e.g. "descended", "Chosen", curses on players): for triggers they never
  // match – firing for every player is worse than not firing. Elsewhere (targets) stay permissive.
  unknownFilterProps.set(`player:${pr}`, (unknownFilterProps.get(`player:${pr}`) ?? 0) + 1)
  return !ctx.strict
}

export function matchPlayer(s: GameState, pid: PlayerId, filter: string | undefined, ctx: FilterCtx): boolean {
  if (!filter) return true
  const p = s.players.find((x) => x.id === pid)
  if (!p || p.eliminated) return false
  for (const altRaw of filter.split(',')) {
    const alt = altRaw.trim()
    const dot = alt.indexOf('.')
    const b = dot >= 0 ? alt.slice(0, dot) : alt
    const props = dot >= 0 ? alt.slice(dot + 1).split('+') : []
    let ok = false
    if (b === 'Player' || b === 'Any') ok = true
    else if (b === 'Opponent') ok = pid !== ctx.controller
    else if (b === 'You') ok = pid === ctx.controller
    if (!ok) continue
    for (const pr of props) ok = ok && playerProp(s, pid, pr, ctx)
    if (ok) return true
  }
  return false
}

/** Does the filter allow players at all? */
export function filterAllowsPlayers(filter: string | undefined): boolean {
  if (!filter) return false
  return filter.split(',').some((a) => /^(Player|Opponent|You|Any)\b/.test(a.trim()))
}

export function filterAllowsCards(filter: string | undefined): boolean {
  if (!filter) return false
  return filter.split(',').some((a) => !/^(Player|Opponent|You)\b/.test(a.trim()))
}

export function matchTarget(s: GameState, t: TargetRef, filter: string | undefined, ctx: FilterCtx): boolean {
  if (t.kind === 'player') return matchPlayer(s, t.id, filter, ctx)
  if (t.kind === 'card') return matchCard(s, t.id, filter, ctx)
  const item = s.stack.find((x) => x.id === t.id)
  if (!item) return false
  return item.kind === 'spell' ? matchCard(s, item.sourceId, filter, ctx) : true
}
