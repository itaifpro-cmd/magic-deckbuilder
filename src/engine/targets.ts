/**
 * Ability lookup, ability chains (SubAbility$), target requirements and legal targets.
 */
import type { CardId, ForgeAbility, GameState, ParsedScript, PlayerId, TargetRef, TargetRequirement } from './types'
import { parseAbility } from './forge/parse'
import { abilityTable } from './scripts'
import { filterAllowsCards, filterAllowsPlayers, matchCard, matchPlayer, type FilterCtx } from './filters'
import { characteristics } from './views'
import { cardName, playerName } from './util'

/** Ability keys: `A:<index>` (ability table) or `S:<svar name>`. */
export function abilityByKey(script: ParsedScript | null, key: string): ForgeAbility | null {
  if (!script) return null
  if (key.startsWith('A:')) return abilityTable(script)[Number(key.slice(2))] ?? null
  if (key.startsWith('S:')) {
    const raw = script.svars[key.slice(2)]
    return raw ? parseAbility(raw) : null
  }
  return null
}

export interface ChainReq {
  key: string
  ability: ForgeAbility
  req: TargetRequirement
  filter: string
}

/** Walk an ability chain (following SubAbility$ and chosen Charm modes). */
export function chainKeys(script: ParsedScript | null, startKey: string, modes?: number[]): string[] {
  const out: string[] = []
  const visit = (key: string, depth: number) => {
    if (depth > 20 || out.includes(key)) return
    const ab = abilityByKey(script, key)
    if (!ab) return
    out.push(key)
    if (ab.api === 'Charm') {
      const choices = (ab.params.Choices ?? '').split(',').map((x) => x.trim()).filter(Boolean)
      const chosen = modes && modes.length ? modes : []
      for (const i of chosen) if (choices[i]) visit(`S:${choices[i]}`, depth + 1)
    }
    if (ab.params.SubAbility) visit(`S:${ab.params.SubAbility}`, depth + 1)
  }
  visit(startKey, 0)
  return out
}

export function charmInfo(script: ParsedScript | null, key: string): { options: string[]; min: number; max: number } | null {
  const ab = abilityByKey(script, key)
  if (!ab || ab.api !== 'Charm') return null
  const choices = (ab.params.Choices ?? '').split(',').map((x) => x.trim()).filter(Boolean)
  const options = choices.map((c) => {
    const sub = script?.svars[c] ? parseAbility(script.svars[c]) : null
    return (sub?.params.SpellDescription ?? c).replace(/CARDNAME/g, script?.name ?? '')
  })
  const num = Number(ab.params.CharmNum ?? '1') || 1
  const min = ab.params.MinCharmNum !== undefined ? Number(ab.params.MinCharmNum) : num
  return { options, min: Math.min(min, choices.length), max: Math.min(num, choices.length) }
}

function targetZones(ab: ForgeAbility): string[] {
  if (ab.params.TgtZone) return ab.params.TgtZone.split(',').map((z) => z.trim().toLowerCase())
  const origin = ab.params.Origin
  if (ab.api === 'ChangeZone' && origin && !/Battlefield/.test(origin) && !/Library|Hand/.test(origin)) return origin.split(',').map((z) => z.trim().toLowerCase())
  return ['battlefield']
}

/** Can `controller`'s ability from `sourceId` target the card (hexproof/shroud/protection)? */
export function canBeTargetedBy(s: GameState, cid: CardId, controller: PlayerId, sourceId: CardId | undefined): boolean {
  const c = s.cards[cid]
  if (!c) return false
  if (c.zone !== 'battlefield') return true
  const ch = characteristics(s, cid)
  if (ch.kw.has('shroud')) return false
  if (ch.kw.has('hexproof') && c.controller !== controller) return false
  if (sourceId && s.cards[sourceId]) {
    const srcColors = characteristics(s, sourceId).colors
    const colorWord: Record<string, string> = { W: 'white', U: 'blue', B: 'black', R: 'red', G: 'green' }
    for (const col of srcColors) if (ch.kw.has(`protection from ${colorWord[col]}`)) return false
    if (ch.kw.has('protection from everything')) return false
  }
  return true
}

/** Legal targets for an ability with ValidTgts / TargetType. */
export function legalTargets(s: GameState, ab: ForgeAbility, controller: PlayerId, sourceId: CardId | undefined, extra: Partial<FilterCtx> = {}): TargetRef[] {
  const filter = ab.params.ValidTgts
  const ctx: FilterCtx = { controller, sourceId, ...extra }
  const out: TargetRef[] = []
  if (ab.params.TargetType && /Spell|Activated|Triggered/.test(ab.params.TargetType)) {
    const wantSpell = /Spell/.test(ab.params.TargetType)
    const wantAbility = /Activated|Triggered/.test(ab.params.TargetType)
    for (const item of s.stack) {
      if (item.sourceId === sourceId && item.kind === 'spell') continue
      if (item.kind === 'spell' && wantSpell && matchCard(s, item.sourceId, filter ?? 'Card', ctx)) out.push({ kind: 'stack', id: item.id })
      else if (item.kind !== 'spell' && wantAbility) out.push({ kind: 'stack', id: item.id })
    }
    return out
  }
  if (!filter) return out
  if (filterAllowsPlayers(filter)) {
    for (const p of s.players) {
      if (p.eliminated) continue
      if (matchPlayer(s, p.id, filter, ctx)) out.push({ kind: 'player', id: p.id })
    }
  }
  if (filterAllowsCards(filter)) {
    for (const zone of targetZones(ab)) {
      let pool: CardId[] = []
      if (zone === 'battlefield') pool = s.battlefield
      else for (const p of s.players) if (!p.eliminated) pool = pool.concat((p as unknown as Record<string, CardId[]>)[zone] ?? [])
      for (const id of pool) {
        if (ab.params.TargetUnique === 'True' && id === sourceId) continue
        if (!matchCard(s, id, filter, ctx)) continue
        if (zone === 'battlefield' && !canBeTargetedBy(s, id, controller, sourceId)) continue
        out.push({ kind: 'card', id })
      }
    }
  }
  return out
}

function reqPrompt(s: GameState, ab: ForgeAbility, sourceId: CardId | undefined): string {
  if (ab.params.TgtPrompt) return ab.params.TgtPrompt.replace(/^Select /, 'Wähle ').replace(/CARDNAME/g, sourceId ? cardName(s, sourceId) : '')
  const api = ab.api
  const map: Record<string, string> = {
    DealDamage: 'Ziel für den Schaden wählen',
    Destroy: 'Was soll zerstört werden?',
    ChangeZone: 'Ziel wählen',
    Pump: 'Welche Kreatur soll verstärkt werden?',
    Counter: 'Welcher Zauberspruch soll neutralisiert werden?',
    PutCounter: 'Wohin kommen die Marken?',
    Tap: 'Was soll getappt werden?',
    Untap: 'Was soll enttappt werden?',
    Attach: 'Woran anlegen?',
    GainControl: 'Wovon übernimmst du die Kontrolle?',
    Discard: 'Welcher Spieler wirft ab?',
    Draw: 'Welcher Spieler zieht?',
    LoseLife: 'Welcher Spieler verliert Leben?',
    GainLife: 'Welcher Spieler erhält Leben?',
    Sacrifice: 'Welcher Spieler opfert?',
    Mill: 'Welcher Spieler mahlt?',
    Fight: 'Gegen wen kämpft die Kreatur?',
  }
  return map[api] ?? 'Ziel wählen'
}

/** Target requirements of an ability chain. */
export function chainRequirements(
  s: GameState,
  script: ParsedScript | null,
  startKey: string,
  controller: PlayerId,
  sourceId: CardId | undefined,
  modes?: number[],
  extra: Partial<FilterCtx> = {},
): ChainReq[] {
  const out: ChainReq[] = []
  for (const key of chainKeys(script, startKey, modes)) {
    const ab = abilityByKey(script, key)!
    if (!ab.params.ValidTgts && !(ab.params.TargetType && /Spell/.test(ab.params.TargetType))) continue
    const legal = legalTargets(s, ab, controller, sourceId, extra)
    let max = ab.params.TargetMax !== undefined ? Number(ab.params.TargetMax) : 1
    let min = ab.params.TargetMin !== undefined ? Number(ab.params.TargetMin) : 1
    if (!Number.isFinite(max)) max = Math.max(1, legal.length)
    if (!Number.isFinite(min)) min = 0
    if (ab.params.TargetMax && !/^\d+$/.test(ab.params.TargetMax)) max = Math.max(1, legal.length)
    out.push({ key, ability: ab, filter: ab.params.ValidTgts ?? 'Card', req: { prompt: reqPrompt(s, ab, sourceId), min, max, legal } })
  }
  return out
}

/** Aura spells target via their Enchant keyword. */
export function auraRequirement(s: GameState, script: ParsedScript | null, controller: PlayerId, sourceId: CardId): ChainReq | null {
  if (!script) return null
  const kw = script.keywords.find((k) => k.startsWith('Enchant:') || k.startsWith('Enchant '))
  if (!kw) return null
  const what = kw.replace(/^Enchant[: ]/, '').split(':')[0].trim()
  const filter = /^player$/i.test(what) ? 'Player' : /^opponent$/i.test(what) ? 'Opponent' : what.replace(/\s+/g, '')
  const ab: ForgeAbility = { kind: 'SP', api: 'Attach', params: { ValidTgts: filter }, raw: `synthetic:aura:${filter}` }
  const legal = legalTargets(s, ab, controller, sourceId)
  return { key: 'AURA', ability: ab, filter, req: { prompt: 'Woran soll die Aura angelegt werden?', min: 1, max: 1, legal } }
}

/** Distribute a flat target list over requirements (drag & drop passes a flat list). */
export function mapTargets(reqs: ChainReq[], flat: TargetRef[]): { map: Record<string, TargetRef[]>; ok: boolean; error?: string } {
  const map: Record<string, TargetRef[]> = {}
  const pool = [...flat]
  const same = (a: TargetRef, b: TargetRef) => a.kind === b.kind && a.id === b.id
  for (const r of reqs) {
    const picked: TargetRef[] = []
    for (let i = 0; i < pool.length && picked.length < r.req.max; ) {
      if (r.req.legal.some((l) => same(l, pool[i]))) {
        picked.push(pool[i])
        pool.splice(i, 1)
      } else i++
    }
    if (picked.length < r.req.min) {
      // reuse an already chosen target if legal (e.g. "target creature … it deals damage to its controller")
      const reuse = flat.find((t) => r.req.legal.some((l) => same(l, t)))
      if (reuse && r.req.min === 1) picked.push(reuse)
    }
    if (picked.length < Math.min(r.req.min, r.req.legal.length)) return { map, ok: false, error: 'Ungültiges Ziel.' }
    map[r.key] = picked
  }
  return { map, ok: true }
}

export function describeTarget(s: GameState, t: TargetRef): string {
  if (t.kind === 'player') return playerName(s, t.id)
  if (t.kind === 'card') return cardName(s, t.id)
  const item = s.stack.find((x) => x.id === t.id)
  return item ? cardName(s, item.sourceId) : 'Zauberspruch'
}

/** Is a previously chosen target still legal? */
export function stillLegal(s: GameState, t: TargetRef, ab: ForgeAbility, controller: PlayerId, sourceId: CardId | undefined): boolean {
  if (t.kind === 'player') return !!s.players.find((p) => p.id === t.id && !p.eliminated) && matchPlayer(s, t.id, ab.params.ValidTgts ?? 'Player', { controller, sourceId })
  if (t.kind === 'stack') return s.stack.some((x) => x.id === t.id)
  const c = s.cards[t.id]
  if (!c) return false
  const zones = targetZones(ab)
  if (!zones.includes(c.zone)) return false
  if (c.zone === 'battlefield' && !canBeTargetedBy(s, t.id, controller, sourceId)) return false
  return matchCard(s, t.id, ab.params.ValidTgts ?? 'Card', { controller, sourceId })
}
