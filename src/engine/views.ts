/**
 * Card characteristics: base face + counters + modifiers + continuous static abilities.
 */
import type { CardDef, CardId, CardView, GameState, ParsedScript } from './types'
import { defOf } from './util'
import { scriptOf } from './scripts'
import { matchCard } from './filters'
import { amountBase } from './amounts'

export interface Characteristics {
  name: string
  supertypes: string[]
  types: string[]
  subtypes: string[]
  colors: string[]
  power: number | null
  toughness: number | null
  basePower: number | null
  baseToughness: number | null
  loyalty: number | null
  cmc: number
  /** lowercase keyword heads used for rules checks */
  kw: Set<string>
  /** display keywords (Title case) */
  keywords: string[]
}

const SUPERTYPES = new Set(['Legendary', 'Basic', 'Snow', 'World', 'Ongoing', 'Elite', 'Host'])
const CARD_TYPES = new Set(['Creature', 'Artifact', 'Enchantment', 'Land', 'Planeswalker', 'Instant', 'Sorcery', 'Battle', 'Kindred', 'Tribal', 'Dungeon', 'Conspiracy', 'Phenomenon', 'Plane', 'Scheme', 'Vanguard'])

export function parseTypeLine(typeLine: string): { supertypes: string[]; types: string[]; subtypes: string[] } {
  const front = (typeLine || '').split(' // ')[0]
  const [left, right = ''] = front.split(/\s+[—–-]\s+/)
  const words = left.split(/\s+/).filter(Boolean)
  return {
    supertypes: words.filter((w) => SUPERTYPES.has(w)),
    types: words.filter((w) => CARD_TYPES.has(w)),
    subtypes: right.split(/\s+/).filter(Boolean),
  }
}

function toNum(v: string | undefined | null): number | null {
  if (v == null || v === '') return null
  const n = parseInt(v, 10)
  return Number.isFinite(n) ? n : 0
}

const HIDDEN_KW: [RegExp, string[]][] = [
  [/CARDNAME can't attack or block/i, ['cantattack', 'cantblock']],
  [/CARDNAME can't block/i, ['cantblock']],
  [/CARDNAME can't attack/i, ['cantattack']],
  [/CARDNAME can't be blocked/i, ['unblockable']],
  [/CARDNAME doesn't untap/i, ['nountap']],
]

export function keywordHead(k: string): string {
  const hidden = HIDDEN_KW.find(([re]) => re.test(k))
  if (hidden) return hidden[1][0]
  const i = k.indexOf(':')
  return (i >= 0 ? k.slice(0, i) : k).trim().toLowerCase()
}

const INTERNAL_KW = new Set(['etbcounter', 'etbreplacement', 'alternative cost', 'mayeffectfromopeninghand', 'cantattack', 'cantblock', 'unblockable', 'nountap'])

function addKeyword(ch: Characteristics, k: string) {
  const hidden = HIDDEN_KW.find(([re]) => re.test(k))
  if (hidden) {
    hidden[1].forEach((h) => ch.kw.add(h))
    return
  }
  const head = keywordHead(k)
  if (!head) return
  ch.kw.add(head)
  if (INTERNAL_KW.has(head) || /^[a-z]/.test(k) || k.includes('CARDNAME')) return
  const disp = (k.includes(':') ? k.split(':')[0] : k).trim()
  if (disp.length < 40 && !ch.keywords.some((x) => x.toLowerCase() === disp.toLowerCase())) ch.keywords.push(disp)
}

/** Face data (front or back) of a card instance. */
export function faceData(s: GameState, cid: CardId): { def: CardDef; face: 0 | 1; name: string; typeLine: string; power?: string; toughness?: string; loyalty?: string; colors: string[]; script: ParsedScript | null } {
  const c = s.cards[cid]
  const def = defOf(s, cid)
  const useBack = !!c.transformed && !!def.back
  const castBack = c.castFace === 1 && !!def.back && (c.zone === 'stack' || (c.zone === 'battlefield' && def.layout === 'modal_dfc'))
  const face = (useBack || castBack ? 1 : 0) as 0 | 1
  const f = face === 1 && def.back ? def.back : null
  return {
    def,
    face,
    name: f?.name ?? def.name,
    typeLine: f?.typeLine ?? def.typeLine,
    power: f ? f.power : def.power,
    toughness: f ? f.toughness : def.toughness,
    loyalty: f ? f.loyalty : def.loyalty,
    colors: f ? f.colors : def.colors,
    script: scriptOf(def, face),
  }
}

const frozenCache = new WeakMap<object, Map<string, Characteristics>>()

/** Characteristics; `base` skips continuous statics (used while evaluating statics themselves). */
export function characteristics(s: GameState, cid: CardId, base = false): Characteristics {
  const frozen = Object.isFrozen(s.cards)
  let cache: Map<string, Characteristics> | undefined
  if (frozen) {
    cache = frozenCache.get(s.cards)
    if (!cache) {
      cache = new Map()
      frozenCache.set(s.cards, cache)
    }
    const hit = cache.get(`${cid}|${base ? 1 : 0}|${s.activePlayerId}`)
    if (hit) return hit
  }
  const res = computeCharacteristics(s, cid, base)
  if (cache) cache.set(`${cid}|${base ? 1 : 0}|${s.activePlayerId}`, res)
  return res
}

function computeCharacteristics(s: GameState, cid: CardId, base: boolean): Characteristics {
  const c = s.cards[cid]
  const fd = faceData(s, cid)
  if (c.faceDown) {
    return {
      name: 'Verdeckt', supertypes: [], types: ['Creature'], subtypes: [], colors: [], power: 2, toughness: 2, basePower: 2, baseToughness: 2,
      loyalty: null, cmc: 0, kw: new Set(), keywords: [],
    }
  }
  const tl = parseTypeLine(fd.typeLine)
  const ch: Characteristics = {
    name: fd.name,
    supertypes: tl.supertypes,
    types: tl.types,
    subtypes: tl.subtypes,
    colors: [...(fd.colors ?? [])],
    power: toNum(fd.power),
    toughness: toNum(fd.toughness),
    basePower: toNum(fd.power),
    baseToughness: toNum(fd.toughness),
    loyalty: toNum(fd.loyalty),
    cmc: fd.def.cmc,
    kw: new Set(),
    keywords: [],
  }
  if (fd.script) for (const k of fd.script.keywords) addKeyword(ch, k)
  if (!fd.script || fd.script.svars.__synthetic) {
    for (const k of fd.def.keywords ?? []) {
      const norm = k.toLowerCase()
      if (!ch.kw.has(norm)) addKeyword(ch, k)
    }
  }
  // "*" P/T (characteristic defining) – evaluated via statics with CharacteristicDefining or stays 0
  // modifiers (animate / pump)
  for (const m of c.modifiers ?? []) {
    if (m.addTypes) {
      for (const t of m.addTypes) {
        if (CARD_TYPES.has(t)) {
          if (!ch.types.includes(t)) ch.types.push(t)
        } else if (!ch.subtypes.includes(t)) ch.subtypes.push(t)
      }
    }
    if (m.setPower !== undefined) ch.power = m.setPower
    if (m.setToughness !== undefined) ch.toughness = m.setToughness
  }
  if (ch.types.includes('Creature')) {
    if (ch.power === null) ch.power = 0
    if (ch.toughness === null) ch.toughness = 0
  }
  if (!base) applyStatics(s, cid, ch)
  if (ch.power !== null && ch.toughness !== null) {
    const plus = (c.counters['+1/+1'] ?? 0) - (c.counters['-1/-1'] ?? 0)
    ch.power += plus
    ch.toughness += plus
    for (const m of c.modifiers ?? []) {
      ch.power += m.power ?? 0
      ch.toughness += m.toughness ?? 0
    }
  }
  for (const m of c.modifiers ?? []) {
    m.addKeywords?.forEach((k) => addKeyword(ch, k))
    m.removeKeywords?.forEach((k) => {
      ch.kw.delete(k.toLowerCase())
      ch.keywords = ch.keywords.filter((x) => x.toLowerCase() !== k.toLowerCase())
    })
  }
  if (ch.types.includes('Planeswalker')) ch.loyalty = c.counters.loyalty ?? (c.zone === 'battlefield' ? 0 : ch.loyalty)
  return ch
}

function staticAffects(s: GameState, sourceId: CardId, st: Record<string, string>, cid: CardId): boolean {
  const src = s.cards[sourceId]
  const ad = st.AffectedDefined
  if (ad) {
    if (/^(Equipped|Enchanted|AttachedTo)$/.test(ad)) return src.attachedTo === cid
    if (ad === 'Self') return sourceId === cid
    return false
  }
  const aff = st.Affected
  if (!aff) return false
  if (/^(You|Player|Opponent)/.test(aff)) return false
  return matchCard(s, cid, aff, { controller: src.controller, sourceId, base: true })
}

function staticActive(s: GameState, sourceId: CardId, st: Record<string, string>, script: ParsedScript | null): boolean {
  const src = s.cards[sourceId]
  if (st.Condition === 'PlayerTurn' && s.activePlayerId !== src.controller) return false
  if (st.Condition === 'NotPlayerTurn' && s.activePlayerId === src.controller) return false
  if (st.IsPresent) {
    const count = s.battlefield.filter((id) => matchCard(s, id, st.IsPresent, { controller: src.controller, sourceId, base: true })).length
    if (!compare(count, st.PresentCompare ?? 'GE1')) return false
  }
  if (st.CheckSVar) {
    const v = amountBase(s, st.CheckSVar, script, { controller: src.controller, sourceId, base: true })
    if (!compare(v, st.SVarCompare ?? 'GE1')) return false
  }
  return true
}

export function compare(v: number, expr: string): boolean {
  const m = expr.match(/^(GE|LE|GT|LT|EQ|NE)(-?\d+)$/)
  if (!m) return true
  const n = Number(m[2])
  switch (m[1]) {
    case 'GE': return v >= n
    case 'LE': return v <= n
    case 'GT': return v > n
    case 'LT': return v < n
    case 'EQ': return v === n
    case 'NE': return v !== n
  }
  return true
}

const sourcesCache = new WeakMap<object, CardId[]>()

/** Battlefield permanents with continuous static abilities (cached for frozen states). */
function staticSources(s: GameState): CardId[] {
  const frozen = Object.isFrozen(s.cards)
  if (frozen) {
    const hit = sourcesCache.get(s.cards)
    if (hit) return hit
  }
  const out: CardId[] = []
  for (const sid of s.battlefield) {
    if (!s.cards[sid]) continue
    const script = faceData(s, sid).script
    if (script?.statics.some((st) => st.Mode === 'Continuous')) out.push(sid)
  }
  if (frozen) sourcesCache.set(s.cards, out)
  return out
}

const modeCache = new WeakMap<object, Map<string, CardId[]>>()

/** Battlefield permanents having a static ability of one of the given modes (cached for frozen states). */
export function permanentsWithStatic(s: GameState, modes: string[]): CardId[] {
  const key = modes.join(',')
  const frozen = Object.isFrozen(s.cards)
  let m: Map<string, CardId[]> | undefined
  if (frozen) {
    m = modeCache.get(s.cards)
    if (!m) modeCache.set(s.cards, (m = new Map()))
    const hit = m.get(key)
    if (hit) return hit
  }
  const out: CardId[] = []
  for (const sid of s.battlefield) {
    if (!s.cards[sid]) continue
    const script = faceData(s, sid).script
    if (script?.statics.some((st) => modes.includes(st.Mode))) out.push(sid)
  }
  m?.set(key, out)
  return out
}

function applyStatics(s: GameState, cid: CardId, ch: Characteristics) {
  for (const sid of staticSources(s)) {
    const src = s.cards[sid]
    if (!src) continue
    const script = faceData(s, sid).script
    if (!script?.statics.length) continue
    for (const st of script.statics) {
      if (st.Mode !== 'Continuous') continue
      if (st.EffectZone && !/Battlefield|All/.test(st.EffectZone)) continue
      if (!staticAffects(s, sid, st, cid)) continue
      if (!staticActive(s, sid, st, script)) continue
      const num = (v: string | undefined) => (v === undefined ? 0 : amountBase(s, v, script, { controller: src.controller, sourceId: sid, base: true }, 0))
      if (st.SetPower !== undefined && ch.power !== null) ch.power = num(st.SetPower)
      if (st.SetToughness !== undefined && ch.toughness !== null) ch.toughness = num(st.SetToughness)
      if (st.AddType) {
        for (const t of st.AddType.split(/\s*&\s*/)) {
          if (CARD_TYPES.has(t)) {
            if (!ch.types.includes(t)) ch.types.push(t)
            if (t === 'Creature') {
              if (ch.power === null) ch.power = 0
              if (ch.toughness === null) ch.toughness = 0
            }
          } else if (!ch.subtypes.includes(t)) ch.subtypes.push(t)
        }
      }
      if (ch.power !== null && st.AddPower !== undefined) ch.power += num(st.AddPower)
      if (ch.toughness !== null && st.AddToughness !== undefined) ch.toughness += num(st.AddToughness)
      if (st.AddKeyword) for (const k of st.AddKeyword.split(/\s*&\s*/)) addKeyword(ch, k)
      if (st.AddHiddenKeyword) for (const k of st.AddHiddenKeyword.split(/\s*&\s*/)) addKeyword(ch, k)
    }
  }
}

// ------------------------------------------------------------------ convenience

export function baseTypes(s: GameState, cid: CardId): string[] {
  const ch = characteristics(s, cid, true)
  return [...ch.supertypes, ...ch.types, ...ch.subtypes]
}

export function hasKeyword(s: GameState, cid: CardId, kw: string): boolean {
  return characteristics(s, cid).kw.has(kw.toLowerCase())
}

export function isType(s: GameState, cid: CardId, type: string): boolean {
  const ch = characteristics(s, cid)
  return ch.types.includes(type) || ch.subtypes.includes(type) || ch.supertypes.includes(type)
}

export function isCreature(s: GameState, cid: CardId): boolean {
  return characteristics(s, cid).types.includes('Creature')
}

export function powerOf(s: GameState, cid: CardId): number {
  return characteristics(s, cid).power ?? 0
}

export function toughnessOf(s: GameState, cid: CardId): number {
  return characteristics(s, cid).toughness ?? 0
}

export function isPermanentCard(def: CardDef, face: 0 | 1 = 0): boolean {
  const tl = face === 1 && def.back ? def.back.typeLine : def.typeLine
  const t = parseTypeLine(tl).types
  return !t.includes('Instant') && !t.includes('Sorcery') && t.length > 0
}

export function getCardView(s: GameState, cid: CardId): CardView {
  const c = s.cards[cid]
  const def = defOf(s, cid)
  const ch = characteristics(s, cid)
  const isCr = ch.types.includes('Creature')
  const haste = ch.kw.has('haste')
  const sick = isCr && c.summoningSick && !haste
  return {
    id: cid,
    def,
    name: ch.name,
    power: ch.power,
    toughness: ch.toughness,
    basePower: ch.basePower,
    baseToughness: ch.baseToughness,
    loyalty: ch.loyalty,
    keywords: ch.keywords,
    types: [...ch.supertypes, ...ch.types],
    subtypes: ch.subtypes,
    isCreature: isCr,
    isLand: ch.types.includes('Land'),
    isPlaneswalker: ch.types.includes('Planeswalker'),
    canAttack: c.zone === 'battlefield' && isCr && !c.tapped && !sick && !ch.kw.has('defender') && !ch.kw.has('cantattack'),
    canBlock: c.zone === 'battlefield' && isCr && !c.tapped && !ch.kw.has('cantblock'),
    hasSummoningSickness: sick,
  }
}
