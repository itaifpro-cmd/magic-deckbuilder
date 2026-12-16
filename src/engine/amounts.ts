/**
 * Numeric expressions of Forge scripts: literal numbers, X, SVars with Count$… forms.
 */
import type { CardId, GameState, ParsedScript, PlayerId, TargetRef } from './types'
import type { FilterCtx } from './filters'
import { matchCard } from './filters'
import { characteristics } from './views'
import { defOf } from './util'

export const unknownAmounts = new Map<string, number>()

export interface AmountCtx extends FilterCtx {
  targets?: TargetRef[]
  triggeredCardId?: CardId
  triggeredPlayerId?: PlayerId
  triggeredAmount?: number
}

function applyMath(v: number, suffix: string | undefined): number {
  if (!suffix) return v
  let out = v
  for (const part of suffix.split('/').filter(Boolean)) {
    let m: RegExpMatchArray | null
    if ((m = part.match(/^Plus\.(-?\d+)$/))) out += Number(m[1])
    else if ((m = part.match(/^Minus\.(\d+)$/))) out -= Number(m[1])
    else if ((m = part.match(/^Times\.(\d+)$/))) out *= Number(m[1])
    else if ((m = part.match(/^DivideEvenlyDown\.(\d+)$/))) out = Math.floor(out / Number(m[1]))
    else if (part === 'HalfDown') out = Math.floor(out / 2)
    else if (part === 'HalfUp') out = Math.ceil(out / 2)
    else if (part === 'Twice') out *= 2
    else if (part === 'Negative') out = -out
    else if ((m = part.match(/^LimitMax\.(\d+)$/))) out = Math.min(out, Number(m[1]))
    else if ((m = part.match(/^LimitMin\.(\d+)$/))) out = Math.max(out, Number(m[1]))
  }
  return out
}

function cardStat(s: GameState, cid: CardId | undefined, stat: string): number | null {
  if (!cid || !s.cards[cid]) return null
  const ch = characteristics(s, cid, false)
  switch (stat) {
    case 'CardPower': return ch.power ?? 0
    case 'CardToughness': return ch.toughness ?? 0
    case 'CardManaCost':
    case 'CardCMC': return defOf(s, cid).cmc
    case 'CardNumColors': return ch.colors.length
  }
  let m: RegExpMatchArray | null
  if ((m = stat.match(/^CardCounters\.(\w+)$/))) {
    const k = m[1] === 'P1P1' ? '+1/+1' : m[1] === 'M1M1' ? '-1/-1' : m[1].toLowerCase()
    return s.cards[cid].counters[k] ?? 0
  }
  return null
}

function firstTargetCard(ctx: AmountCtx): CardId | undefined {
  return ctx.targets?.find((t) => t.kind === 'card')?.id
}

/** Evaluate an SVar expression (`Count$Valid Creature.YouCtrl`, `Targeted$CardPower`, …). */
export function evalExpr(s: GameState, expr: string, script: ParsedScript | null, ctx: AmountCtx, dflt: number, depth = 0): number {
  if (depth > 6) return dflt
  const [head, ...rest] = expr.split('$')
  const body = rest.join('$')
  const me = s.players.find((p) => p.id === ctx.controller)
  let m: RegExpMatchArray | null
  if (head === 'Number') return Number(body) || 0
  if (head === 'SVar') return amountBase(s, body, script, ctx, dflt, depth + 1)
  if (head === 'Targeted' || head === 'ParentTargeted') {
    const v = cardStat(s, firstTargetCard(ctx), body.split('/')[0])
    if (v !== null) return applyMath(v, body.split('/').slice(1).join('/'))
  }
  if (head === 'TriggeredCard' || head === 'TriggeredNewCardLKICopy' || head === 'TriggeredCardLKICopy') {
    const v = cardStat(s, ctx.triggeredCardId, body.split('/')[0])
    if (v !== null) return applyMath(v, body.split('/').slice(1).join('/'))
  }
  if (head === 'TriggerCount' && /DamageAmount|Amount/.test(body)) return ctx.triggeredAmount ?? dflt
  // "that many" for "one or more … attack" triggers (TriggerObjectsAttackers$Amount)
  if (head.startsWith('TriggerObjects') && body.startsWith('Amount')) return applyMath(ctx.triggeredAmount ?? dflt, body.split('/').slice(1).join('/'))
  if (head === 'Remembered') {
    if (body.startsWith('Amount')) return applyMath(ctx.remembered?.length ?? 0, body.split('/').slice(1).join('/'))
    const v = cardStat(s, ctx.remembered?.[0], body.split('/')[0])
    if (v !== null) return v
  }
  if (head === 'Count') {
    const [what, ...mathParts] = body.split('/')
    const math = mathParts.join('/')
    if (what === 'xPaid' || what === 'xPaidValue') return applyMath(ctx.xPaid ?? 0, math)
    if ((m = what.match(/^Valid(Hand|Graveyard|Exile|Library|Battlefield)? (.+)$/))) {
      const zone = (m[1] ?? 'Battlefield').toLowerCase()
      let pool: CardId[] = []
      if (zone === 'battlefield') pool = s.battlefield
      else for (const p of s.players) pool = pool.concat((p as unknown as Record<string, CardId[]>)[zone] ?? [])
      const n = pool.filter((id) => matchCard(s, id, m![2], ctx)).length
      return applyMath(n, math)
    }
    if (what === 'CardsInYourHand' || what === 'InYourHand') return applyMath(me?.hand.length ?? 0, math)
    if (what === 'InYourYard' || what === 'CardsInYourYard') return applyMath(me?.graveyard.length ?? 0, math)
    if (what === 'InYourLibrary') return applyMath(me?.library.length ?? 0, math)
    if (what === 'YourLifeTotal') return applyMath(me?.life ?? 0, math)
    if (what === 'YourStartingLife') return applyMath(s.rules.startingLife, math)
    if (what === 'OppGreatestLifeTotal') return applyMath(Math.max(0, ...s.players.filter((p) => p.id !== ctx.controller && !p.eliminated).map((p) => p.life)), math)
    if (what === 'YourPoisonCounters') return applyMath(me?.poison ?? 0, math)
    if ((m = what.match(/^TypeInYourYard\.(\w+)$/))) return applyMath(me?.graveyard.filter((id) => characteristics(s, id, true).types.includes(m![1])).length ?? 0, math)
    if ((m = what.match(/^Card(Power|Toughness|ManaCost|CMC|NumColors|Counters\.\w+)$/))) {
      const v = cardStat(s, ctx.sourceId, `Card${m[1]}`)
      if (v !== null) return applyMath(v, math)
    }
    if (what === 'Domain') {
      const types = new Set<string>()
      for (const id of s.battlefield) {
        const c = s.cards[id]
        if (c.controller !== ctx.controller) continue
        for (const t of characteristics(s, id, true).subtypes) if (['Plains', 'Island', 'Swamp', 'Mountain', 'Forest'].includes(t)) types.add(t)
      }
      return applyMath(types.size, math)
    }
    if (what === 'Opponents' || what === 'OpponentsCount') return applyMath(s.players.filter((p) => p.id !== ctx.controller && !p.eliminated).length, math)
    if (what === 'SpellsCastThisTurn') return dflt
  }
  unknownAmounts.set(expr, (unknownAmounts.get(expr) ?? 0) + 1)
  return dflt
}

/** Resolve an amount parameter value (number, X, SVar name, `-X`). */
export function amountBase(s: GameState, value: string | undefined, script: ParsedScript | null, ctx: AmountCtx, dflt = 1, depth = 0): number {
  if (value === undefined || value === null || value === '') return dflt
  const v = value.trim()
  if (/^-?\d+$/.test(v)) return Number(v)
  if (v.startsWith('+') && /^\+\d+$/.test(v)) return Number(v.slice(1))
  if (v.startsWith('-')) return -amountBase(s, v.slice(1), script, ctx, dflt, depth + 1)
  if (v.startsWith('+')) return amountBase(s, v.slice(1), script, ctx, dflt, depth + 1)
  const svar = script?.svars[v]
  if (svar !== undefined) {
    if (/^-?\d+$/.test(svar.trim())) return Number(svar)
    if (svar.includes('$')) return evalExpr(s, svar, script, ctx, v === 'X' && ctx.xPaid !== undefined ? ctx.xPaid : dflt, depth + 1)
  }
  if ((v === 'X' || v === 'Y') && ctx.xPaid !== undefined) return ctx.xPaid
  if (v.includes('$')) return evalExpr(s, v, script, ctx, dflt, depth + 1)
  unknownAmounts.set(v, (unknownAmounts.get(v) ?? 0) + 1)
  return dflt
}
