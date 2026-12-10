/**
 * Mana costs, mana sources and the automatic payment solver.
 */
import type { CardId, GameState, ManaColor, ManaPool, PlayerId } from './types'
import { defOf, player, warnUnsupported } from './util'
import { scriptOf } from './scripts'
import { baseTypes, hasKeyword } from './views'

export const MANA_COLORS: ManaColor[] = ['W', 'U', 'B', 'R', 'G', 'C']
export const WUBRG: ManaColor[] = ['W', 'U', 'B', 'R', 'G']

export function emptyPool(): ManaPool {
  return { W: 0, U: 0, B: 0, R: 0, G: 0, C: 0 }
}

export interface Pip {
  /** acceptable colours ('C' = colourless specifically) */
  options: ManaColor[]
  /** Phyrexian: may be paid with 2 life */
  phyrexian?: boolean
  /** "{2/W}": may be paid with 2 generic */
  twoGeneric?: boolean
}

export interface ManaCost {
  generic: number
  pips: Pip[]
  x: number
}

export function zeroCost(): ManaCost {
  return { generic: 0, pips: [], x: 0 }
}

const COLOR_CHARS = new Set(['W', 'U', 'B', 'R', 'G', 'C'])

function parseSymbol(sym: string, out: ManaCost) {
  const s = sym.toUpperCase().trim()
  if (!s) return
  if (/^\d+$/.test(s)) {
    out.generic += Number(s)
    return
  }
  if (s === 'X' || s === 'Y' || s === 'Z') {
    out.x += 1
    return
  }
  if (s === 'S') {
    out.generic += 1
    return
  }
  if (COLOR_CHARS.has(s)) {
    out.pips.push({ options: [s as ManaColor] })
    return
  }
  const parts = s.split('/')
  if (parts.length >= 2) {
    const phyrexian = parts.includes('P')
    const two = parts.includes('2')
    const colors = parts.filter((p) => COLOR_CHARS.has(p)) as ManaColor[]
    if (colors.length) {
      out.pips.push({ options: colors, phyrexian: phyrexian || undefined, twoGeneric: two || undefined })
      return
    }
  }
  if (s === 'HW' || s === 'HR') {
    out.pips.push({ options: [s[1] as ManaColor] })
    return
  }
}

/** Parse Scryfall (`{2}{G}{G}`) or Forge (`2 G G`, `W/U`, `no cost`) mana cost strings. */
export function parseManaCost(str: string | undefined | null): ManaCost {
  const out = zeroCost()
  if (!str) return out
  const t = str.trim()
  if (!t || /^no cost$/i.test(t)) return out
  if (t.includes('{')) {
    for (const m of t.matchAll(/\{([^}]+)\}/g)) parseSymbol(m[1], out)
  } else {
    for (const part of t.split(/\s+/)) parseSymbol(part, out)
  }
  return out
}

export function addCosts(a: ManaCost, b: ManaCost): ManaCost {
  return { generic: a.generic + b.generic, pips: [...a.pips, ...b.pips], x: a.x + b.x }
}

export function costCmc(c: ManaCost, xValue = 0): number {
  return c.generic + c.pips.length + c.x * xValue
}

export function costToString(c: ManaCost, xValue?: number): string {
  const parts: string[] = []
  for (let i = 0; i < c.x; i++) parts.push(xValue !== undefined ? `{${xValue}}` : '{X}')
  if (c.generic || (!c.pips.length && !c.x)) parts.push(`{${c.generic}}`)
  for (const p of c.pips) parts.push(`{${p.twoGeneric ? '2/' : ''}${p.options.join('/')}${p.phyrexian ? '/P' : ''}}`)
  return parts.join('')
}

// ------------------------------------------------------------------ sources

export interface ManaAbilityInfo {
  abilityIndex: number
  /** each entry = one mana unit with acceptable colours */
  units: ManaColor[][]
  /** generic mana the ability itself costs (Signets) */
  extraGeneric: number
  sacrifice: boolean
  /** requires tapping the source */
  tap: boolean
  payLife: number
}

export interface ManaSource {
  cardId: CardId
  abilities: ManaAbilityInfo[]
  isLand: boolean
  isCreature: boolean
}

const LAND_TYPE_COLOR: Record<string, ManaColor> = { Plains: 'W', Island: 'U', Swamp: 'B', Mountain: 'R', Forest: 'G' }

export function commanderIdentity(s: GameState, pid: PlayerId): ManaColor[] {
  const p = player(s, pid)
  const set = new Set<ManaColor>()
  for (const cid of p.commanderIds) defOf(s, cid).colorIdentity.forEach((c) => set.add(c as ManaColor))
  return WUBRG.filter((c) => set.has(c))
}

/** Translate a Forge `Produced$` value into mana units. */
export function producedUnits(s: GameState, controller: PlayerId, produced: string, amount: number): ManaColor[][] {
  const p = produced.trim()
  let one: ManaColor[][] = []
  if (/^Combo /.test(p)) {
    const rest = p.slice(6).trim()
    let opts: ManaColor[]
    if (/ColorIdentity/i.test(rest)) {
      opts = commanderIdentity(s, controller)
      if (!opts.length) opts = ['C']
    } else if (/Any/i.test(rest)) opts = [...WUBRG]
    else opts = rest.split(/\s+/).filter((x) => COLOR_CHARS.has(x)) as ManaColor[]
    if (!opts.length) opts = [...WUBRG]
    one = [opts]
  } else if (/^Any$/i.test(p) || /^Chosen/i.test(p)) {
    one = [[...WUBRG]]
  } else {
    const syms = p.split(/\s+/).filter((x) => COLOR_CHARS.has(x)) as ManaColor[]
    one = syms.length ? syms.map((c) => [c]) : [['C']]
  }
  const out: ManaColor[][] = []
  for (let i = 0; i < Math.max(1, amount); i++) out.push(...one.map((u) => [...u]))
  return out
}

/** All untapped mana sources of a player with what they can produce right now. */
export function manaSources(s: GameState, pid: PlayerId, opts: { includeSacrifice?: boolean } = {}): ManaSource[] {
  const out: ManaSource[] = []
  for (const cid of s.battlefield) {
    const c = s.cards[cid]
    if (!c || c.controller !== pid || c.tapped) continue
    const info = manaAbilitiesOf(s, cid)
    if (!info.length) continue
    const types = baseTypes(s, cid)
    const isCreature = types.includes('Creature')
    const sick = isCreature && c.summoningSick && !hasKeyword(s, cid, 'haste')
    const usable = info.filter((a) => (!a.tap || !sick) && (opts.includeSacrifice !== false || !a.sacrifice))
    if (usable.length) out.push({ cardId: cid, abilities: usable, isLand: types.includes('Land'), isCreature })
  }
  return out
}

/** Mana abilities of a permanent (from its Forge script, land types or Scryfall data). */
export function manaAbilitiesOf(s: GameState, cid: CardId): ManaAbilityInfo[] {
  const c = s.cards[cid]
  const def = defOf(s, cid)
  const script = scriptOf(def, c.transformed ? 1 : 0)
  const out: ManaAbilityInfo[] = []
  const abilities = script?.abilities ?? []
  abilities.forEach((a, idx) => {
    if (a.kind !== 'AB') return
    if (a.api !== 'Mana' && a.api !== 'ManaReflected') return
    const cost = parseAbilityCost(a.params.Cost ?? '')
    if (cost.unsupported.length || cost.discard || cost.exile || cost.counters.length || cost.untap) return
    if (cost.sacrificeOther) return
    const amount = /^\d+$/.test(a.params.Amount ?? '') ? Number(a.params.Amount) : 1
    const units = a.api === 'ManaReflected' ? [[...WUBRG]] : producedUnits(s, c.controller, a.params.Produced ?? 'C', amount)
    out.push({
      abilityIndex: idx,
      units,
      extraGeneric: cost.mana.generic + cost.mana.pips.length,
      sacrifice: cost.sacrificeSelf,
      tap: cost.tap,
      payLife: cost.payLife,
    })
  })
  if (!out.length) {
    // Land types (basic & dual lands without explicit mana ability)
    const sub = c.transformed && def.back ? def.back.typeLine : def.typeLine
    const colors = Object.entries(LAND_TYPE_COLOR).filter(([t]) => new RegExp(`\\b${t}\\b`).test(sub)).map(([, col]) => col)
    if (colors.length && /Land/.test(sub)) out.push({ abilityIndex: -1, units: [colors], extraGeneric: 0, sacrifice: false, tap: true, payLife: 0 })
    else if (!script && def.producedMana?.length && /\{T\}: Add/i.test(def.oracleText)) {
      const cols = def.producedMana.filter((x) => COLOR_CHARS.has(x)) as ManaColor[]
      if (cols.length) out.push({ abilityIndex: -1, units: [cols], extraGeneric: 0, sacrifice: false, tap: true, payLife: 0 })
    }
  }
  return out
}

// ------------------------------------------------------------------ ability costs

export interface AbilityCost {
  mana: ManaCost
  tap: boolean
  untap: boolean
  sacrificeSelf: boolean
  /** Sac<n/Type> of other permanents */
  sacrificeOther?: { count: number; type: string }
  discard?: { count: number; type: string }
  exile?: { count: number; type: string; zone: 'graveyard' | 'battlefield' | 'hand' }
  payLife: number
  counters: { type: string; delta: number }[]
  unsupported: string[]
}

export function counterKey(forgeType: string): string {
  const t = forgeType.toUpperCase()
  if (t === 'P1P1') return '+1/+1'
  if (t === 'M1M1') return '-1/-1'
  if (t === 'LOYALTY') return 'loyalty'
  if (t === 'POISON') return 'poison'
  return forgeType.toLowerCase()
}

const costCache = new Map<string, AbilityCost>()

export function parseAbilityCost(str: string): AbilityCost {
  const hit = costCache.get(str)
  if (hit) return hit
  const out: AbilityCost = { mana: zeroCost(), tap: false, untap: false, sacrificeSelf: false, payLife: 0, counters: [], unsupported: [] }
  const tokens = str.match(/\w+<[^>]*>|\S+/g) ?? []
  for (const tok of tokens) {
    const m = tok.match(/^(\w+)<([^>]*)>$/)
    if (m) {
      const [, kind, argStr] = m
      const args = argStr.split('/')
      const n = Number(args[0])
      const count = Number.isFinite(n) ? n : 1
      switch (kind) {
        case 'Sac':
          if (/^(CARDNAME|Self|OriginalHost)$/i.test(args[1] ?? '')) out.sacrificeSelf = true
          else out.sacrificeOther = { count, type: args[1] ?? 'Permanent' }
          break
        case 'Discard':
          out.discard = { count, type: args[1] ?? 'Card' }
          break
        case 'PayLife':
          out.payLife += count
          break
        case 'AddCounter':
          out.counters.push({ type: counterKey(args[1] ?? 'P1P1'), delta: count })
          break
        case 'SubCounter':
          out.counters.push({ type: counterKey(args[1] ?? 'P1P1'), delta: -count })
          break
        case 'Exile':
          out.exile = { count, type: args[1] ?? 'Card', zone: /CARDNAME/.test(args[1] ?? '') ? 'battlefield' : 'graveyard' }
          if (/CARDNAME/.test(args[1] ?? '')) out.sacrificeSelf = true
          break
        case 'ExileFromGrave':
          out.exile = { count, type: args[1] ?? 'Card', zone: 'graveyard' }
          break
        default:
          out.unsupported.push(kind)
      }
      continue
    }
    if (tok === 'T') out.tap = true
    else if (tok === 'Q') out.untap = true
    else if (/^(\d+|[WUBRGCXS]|[WUBRGC2]\/[WUBRGP])$/i.test(tok)) parseSymbol(tok, out.mana)
    else out.unsupported.push(tok)
  }
  costCache.set(str, out)
  return out
}

// ------------------------------------------------------------------ payment solver

export interface PaymentPlan {
  taps: { cardId: CardId; abilityIndex: number; sacrifice: boolean; payLife: number }[]
  poolUse: ManaPool
  /** mana produced but not needed – goes into the pool */
  leftover: ManaPool
  life: number
}

interface Unit {
  opts: ManaColor[]
}

interface Chosen {
  src: ManaSource
  ab: ManaAbilityInfo
}

function abilityScore(src: ManaSource, ab: ManaAbilityInfo): number {
  // lower = use first: inflexible lands first, creatures and sacrifice sources last
  let score = 0
  const colors = new Set(ab.units.flat())
  score += colors.size * 3
  if (ab.sacrifice) score += 100
  if (ab.payLife) score += 8
  if (src.isCreature) score += 6
  if (!src.isLand) score += 2
  if (ab.extraGeneric) score += 4
  return score
}

/**
 * Find a way to pay `cost` (with X = xValue, plus `extraGeneric`) from the pool and untapped sources.
 * Returns null when impossible. Pure – does not modify the state.
 */
export function planPayment(
  s: GameState,
  pid: PlayerId,
  cost: ManaCost,
  xValue = 0,
  opts: { allowSacrifice?: boolean; exclude?: CardId[] } = {},
): PaymentPlan | null {
  const p = player(s, pid)
  const pool: ManaPool = { ...p.manaPool }
  const sources = manaSources(s, pid).filter((x) => !opts.exclude?.includes(x.cardId))
  const candidates: Chosen[] = []
  for (const src of sources) {
    for (const ab of src.abilities) {
      if (ab.sacrifice && opts.allowSacrifice === false) continue
      candidates.push({ src, ab })
    }
  }
  candidates.sort((a, b) => abilityScore(a.src, a.ab) - abilityScore(b.src, b.ab))

  const pips = [...cost.pips].sort((a, b) => a.options.length - b.options.length)
  let generic = cost.generic + cost.x * xValue

  const used = new Set<CardId>()
  const chosen: Chosen[] = []
  const floating: Unit[] = []
  const poolUse = emptyPool()
  let life = 0

  // 1) coloured pips
  const takeFromPool = (options: ManaColor[]): boolean => {
    for (const c of options) {
      if (pool[c] > 0) {
        pool[c]--
        poolUse[c]++
        return true
      }
    }
    return false
  }
  const takeFloating = (options: ManaColor[]): boolean => {
    const i = floating.findIndex((u) => u.opts.some((o) => options.includes(o)))
    if (i < 0) return false
    floating.splice(i, 1)
    return true
  }
  const addSource = (options: ManaColor[] | null): boolean => {
    for (const cand of candidates) {
      if (used.has(cand.src.cardId)) continue
      if (options && !cand.ab.units.some((u) => u.some((o) => options.includes(o)))) continue
      used.add(cand.src.cardId)
      chosen.push(cand)
      generic += cand.ab.extraGeneric
      life += cand.ab.payLife
      const units = cand.ab.units.map((u) => ({ opts: u }))
      if (options) {
        const i = units.findIndex((u) => u.opts.some((o) => options.includes(o)))
        units.splice(i, 1)
      } else {
        units.splice(0, 1)
      }
      floating.push(...units)
      return true
    }
    return false
  }

  for (const pip of pips) {
    if (takeFromPool(pip.options)) continue
    if (takeFloating(pip.options)) continue
    if (addSource(pip.options)) continue
    if (pip.twoGeneric) {
      generic += 2
      continue
    }
    if (pip.phyrexian && p.life - life > 2) {
      life += 2
      continue
    }
    return null
  }

  // 2) generic: pool first, then floating units, then more sources (multi-unit first)
  const poolOrder: ManaColor[] = ['C', 'W', 'U', 'B', 'R', 'G']
  while (generic > 0) {
    const c = poolOrder.find((x) => pool[x] > 0)
    if (c) {
      pool[c]--
      poolUse[c]++
      generic--
      continue
    }
    if (floating.length) {
      floating.shift()
      generic--
      continue
    }
    // prefer sources with more units (Sol Ring) when generic need is >= 2
    if (generic >= 2) {
      const multi = candidates.find((cand) => !used.has(cand.src.cardId) && cand.ab.units.length >= 2 && !cand.ab.sacrifice)
      if (multi) {
        used.add(multi.src.cardId)
        chosen.push(multi)
        generic += multi.ab.extraGeneric
        life += multi.ab.payLife
        floating.push(...multi.ab.units.map((u) => ({ opts: u })))
        continue
      }
    }
    if (!addSource(null)) return null
    generic--
  }
  if (life > 0 && p.life - life <= 0) return null

  const leftover = emptyPool()
  for (const u of floating) leftover[u.opts[0]]++
  return {
    taps: chosen.map((c) => ({ cardId: c.src.cardId, abilityIndex: c.ab.abilityIndex, sacrifice: c.ab.sacrifice, payLife: c.ab.payLife })),
    poolUse,
    leftover,
    life,
  }
}

/** Maximum mana (count) a player could produce now – rough, for AI planning and X. */
export function potentialMana(s: GameState, pid: PlayerId, allowSacrifice = false): number {
  const p = player(s, pid)
  let total = MANA_COLORS.reduce((t, c) => t + p.manaPool[c], 0)
  for (const src of manaSources(s, pid)) {
    const best = src.abilities
      .filter((a) => allowSacrifice || !a.sacrifice)
      .reduce((m, a) => Math.max(m, a.units.length - a.extraGeneric), 0)
    total += Math.max(0, best)
  }
  return total
}

export function canPay(s: GameState, pid: PlayerId, cost: ManaCost, xValue = 0): boolean {
  return planPayment(s, pid, cost, xValue) !== null
}

/** Largest X payable for a cost. */
export function maxX(s: GameState, pid: PlayerId, cost: ManaCost): number {
  if (!cost.x) return 0
  const cap = potentialMana(s, pid, true)
  for (let x = cap; x >= 0; x--) if (planPayment(s, pid, cost, x)) return x
  return 0
}

/** Execute a payment plan on the draft state. Returns ids of sacrificed sources. */
export function applyPayment(s: GameState, pid: PlayerId, plan: PaymentPlan, onSacrifice: (cid: CardId) => void): void {
  const p = player(s, pid)
  for (const c of MANA_COLORS) p.manaPool[c] = Math.max(0, p.manaPool[c] - plan.poolUse[c]) + plan.leftover[c]
  for (const t of plan.taps) {
    const card = s.cards[t.cardId]
    if (!card) continue
    card.tapped = true
    if (t.sacrifice) onSacrifice(t.cardId)
  }
  if (plan.life) {
    p.life -= plan.life
  }
}

/** Mana produced when a human taps a source manually. */
export function tapSourceForMana(s: GameState, pid: PlayerId, cid: CardId, color?: ManaColor): { ok: boolean; error?: string; sacrifice?: boolean; life?: number } {
  const c = s.cards[cid]
  if (!c || c.zone !== 'battlefield' || c.controller !== pid) return { ok: false, error: 'Das ist keine Manaquelle von dir.' }
  if (c.tapped) return { ok: false, error: 'Bereits getappt.' }
  const abilities = manaAbilitiesOf(s, cid)
  if (!abilities.length) return { ok: false, error: 'Diese Karte erzeugt kein Mana.' }
  const types = baseTypes(s, cid)
  if (types.includes('Creature') && c.summoningSick && !hasKeyword(s, cid, 'haste')) return { ok: false, error: 'Die Kreatur ist noch nicht einsatzbereit (Einsatzverzögerung).' }
  const ab = (color && abilities.find((a) => a.units.some((u) => u.includes(color)) && !a.extraGeneric)) || abilities.find((a) => !a.extraGeneric && !a.sacrifice) || abilities[0]
  const p = player(s, pid)
  if (ab.extraGeneric) {
    // pay the ability's own cost from the pool
    let need = ab.extraGeneric
    for (const col of ['C', 'W', 'U', 'B', 'R', 'G'] as ManaColor[]) {
      while (need > 0 && p.manaPool[col] > 0) {
        p.manaPool[col]--
        need--
      }
    }
    if (need > 0) return { ok: false, error: 'Dafür brauchst du zuerst Mana im Pool.' }
  }
  c.tapped = true
  for (const u of ab.units) {
    const col = color && u.includes(color) ? color : u[0]
    p.manaPool[col]++
  }
  if (ab.payLife) p.life -= ab.payLife
  if (ab.abilityIndex < 0 && !abilities.length) warnUnsupported(s, 'mana:none')
  return { ok: true, sacrifice: ab.sacrifice, life: ab.payLife }
}

export function emptyManaPools(s: GameState): void {
  for (const p of s.players) p.manaPool = emptyPool()
}
