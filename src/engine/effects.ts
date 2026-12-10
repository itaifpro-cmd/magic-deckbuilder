/**
 * Effect interpreter for Forge abilities (`DealDamage`, `Draw`, `ChangeZone`, …) with
 * resumable resolution: when a player has to decide something mid-resolution the state of the
 * resolution is kept in `state.resolving` and continued after the `answer` action.
 */
import type { CardId, Decision, DecisionAnswer, ForgeAbility, GameState, ManaColor, Modifier, ParsedScript, PlayerId, StackItem, TargetRef, ZoneName } from './types'
import type { Resolution } from './internal'
import {
  addCounters, attach, createTokens, creatureTypesByFrequency, dealDamage, destroy, drawCards, eliminate, gainLife, loseLife, millCards, moveCard, sacrifice, setTapped, shuffleLibrary,
} from './core'
import { cardName, defOf, emitUi, internal, log, nextId, opponents, player, playerName, randInt, warnUnsupported } from './util'
import { abilityByKey, describeTarget, legalTargets, stillLegal } from './targets'
import { amountBase, type AmountCtx } from './amounts'
import { matchCard, matchPlayer } from './filters'
import { characteristics, compare, faceData, isCreature, isPermanentCard, powerOf } from './views'
import { counterKey, parseManaCost, planPayment, applyPayment, producedUnits, WUBRG } from './mana'
import { scriptOf } from './scripts'
import { tokenDefFromText, copyTokenDef } from './tokens'
import { aiAnswer } from './ai'
import { svarAbility } from './forge/parse'
import { current, isDraft } from 'immer'
import { fireEvent } from './triggers'

type Result = 'done' | 'wait'

// ------------------------------------------------------------------ context helpers

interface Env {
  s: GameState
  r: Resolution
  ab: ForgeAbility
  key: string
  script: ParsedScript | null
  sourceId: CardId
  controller: PlayerId
}

function itemCtx(r: Resolution): Record<string, unknown> {
  return (r.item.ctx ?? {}) as Record<string, unknown>
}

function triggeredCard(r: Resolution): CardId | undefined {
  const ev = itemCtx(r).event as { cardId?: CardId } | undefined
  return ev?.cardId
}

function amountCtx(e: Env): AmountCtx {
  const ev = itemCtx(e.r).event as { cardId?: CardId; playerId?: PlayerId; amount?: number } | undefined
  return {
    controller: e.controller,
    sourceId: e.sourceId,
    remembered: e.r.remembered,
    xPaid: e.r.item.xValue,
    targets: abilityTargets(e).length ? abilityTargets(e) : e.r.lastTargets,
    triggeredCardId: ev?.cardId,
    triggeredPlayerId: ev?.playerId,
    triggeredAmount: ev?.amount,
    targetedPlayers: [...abilityTargets(e), ...e.r.lastTargets].filter((t) => t.kind === 'player').map((t) => t.id),
  }
}

function amt(e: Env, v: string | undefined, dflt = 1): number {
  return amountBase(e.s, v, e.script, amountCtx(e), dflt)
}

/** Targets chosen for this ability (still legal ones). */
function abilityTargets(e: Env): TargetRef[] {
  // Overload: "target" becomes "each" – every legal object is affected (nothing is targeted)
  if (itemCtx(e.r).overload && e.ab.params.ValidTgts) return legalTargets(e.s, e.ab, e.controller, e.sourceId)
  const map = (itemCtx(e.r).targetMap ?? {}) as Record<string, TargetRef[]>
  const list = map[e.key] ?? []
  return list.filter((t) => stillLegal(e.s, t, e.ab, e.controller, e.sourceId))
}

function hasTargets(e: Env): boolean {
  return !!e.ab.params.ValidTgts || !!(e.ab.params.TargetType && /Spell/.test(e.ab.params.TargetType))
}

function controllerOfRef(s: GameState, t: TargetRef): PlayerId | undefined {
  if (t.kind === 'player') return t.id
  if (t.kind === 'card') return s.cards[t.id]?.controller
  return s.stack.find((x) => x.id === t.id)?.controller
}

const purposeOf = (zones: string[], dest: string): 'putBack' | 'search' => (zones.includes('hand') && dest === 'library' ? 'putBack' : 'search')

function definedCards(e: Env, spec: string | undefined, dflt: 'Self' | 'none' = 'none'): CardId[] {
  const s = e.s
  const v = spec ?? (dflt === 'Self' ? 'Self' : undefined)
  if (!v) return []
  const out: CardId[] = []
  for (const part of v.split(' & ')) {
    const p = part.trim()
    if (p === 'Self' || p === 'OriginalHost' || p === 'Self.Remembered') out.push(e.sourceId)
    else if (p === 'Targeted' || p === 'ParentTarget' || p === 'TargetedCard' || p === 'Targeted.Self') {
      const list = abilityTargets(e).length ? abilityTargets(e) : e.r.lastTargets
      for (const t of list) if (t.kind === 'card') out.push(t.id)
    } else if (p === 'Remembered' || p === 'RememberedCard' || p === 'DirectRemembered') out.push(...e.r.remembered.filter((id) => s.cards[id]))
    else if (p === 'Enchanted' || p === 'Equipped' || p === 'AttachedTo') {
      const host = s.cards[e.sourceId]?.attachedTo
      if (host) out.push(host)
    } else if (/^Triggered(Card|NewCardLKICopy|CardLKICopy|Attacker|Blocker|Object|Spell)?$/.test(p) || p === 'TriggeredSource') {
      const ev = itemCtx(e.r).event as { cardId?: CardId; sourceId?: CardId } | undefined
      const id = p === 'TriggeredSource' ? ev?.sourceId : ev?.cardId
      if (id) out.push(id)
    } else if (p === 'TopOfLibrary') {
      const top = player(s, e.controller).library[0]
      if (top) out.push(top)
    } else if (p.startsWith('Valid ')) {
      const f = p.slice(6)
      out.push(...s.battlefield.filter((id) => matchCard(s, id, f, amountCtx(e))))
    } else if (p === 'Imprinted' || p === 'ChosenCard') {
      /* not tracked */
    }
  }
  return [...new Set(out)]
}

function definedPlayers(e: Env, spec: string | undefined, dflt: string = 'You'): PlayerId[] {
  const s = e.s
  const v = spec ?? dflt
  const out: PlayerId[] = []
  const alive = s.players.filter((p) => !p.eliminated)
  for (const part of v.split(' & ')) {
    const p = part.trim()
    switch (p) {
      case 'You':
        out.push(e.controller)
        break
      case 'Player':
        out.push(...alive.map((x) => x.id))
        break
      case 'Opponent':
      case 'Player.Opponent':
      case 'Opponents':
      case 'OppNonActive':
        out.push(...opponents(s, e.controller).map((x) => x.id))
        break
      case 'Player.nonYou':
      case 'Player.Other':
        out.push(...alive.filter((x) => x.id !== e.controller).map((x) => x.id))
        break
      case 'Targeted':
      case 'TargetedPlayer':
      case 'ParentTarget': {
        const list = abilityTargets(e).length ? abilityTargets(e) : e.r.lastTargets
        for (const t of list) if (t.kind === 'player') out.push(t.id)
        break
      }
      case 'TargetedController':
      case 'TargetedOwner': {
        const list = abilityTargets(e).length ? abilityTargets(e) : e.r.lastTargets
        for (const t of list) {
          if (t.kind === 'card') {
            const c = s.cards[t.id]
            if (c) out.push(p === 'TargetedOwner' ? c.owner : c.controller)
          } else if (t.kind === 'stack') {
            const it = s.stack.find((x) => x.id === t.id)
            if (it) out.push(it.controller)
          }
        }
        break
      }
      case 'TriggeredPlayer':
      case 'TriggeredActivator':
      case 'TriggeredCardController':
      case 'TriggeredCardOwner':
      case 'TriggeredTarget':
      case 'TriggeredDefendingPlayer': {
        const ev = itemCtx(e.r).event as { playerId?: PlayerId; activator?: PlayerId; cardId?: CardId; target?: TargetRef; defender?: TargetRef } | undefined
        if (!ev) break
        if (p === 'TriggeredActivator' && ev.activator) out.push(ev.activator)
        else if ((p === 'TriggeredCardController' || p === 'TriggeredCardOwner') && ev.cardId && s.cards[ev.cardId]) out.push(p === 'TriggeredCardOwner' ? s.cards[ev.cardId].owner : s.cards[ev.cardId].controller)
        else if (p === 'TriggeredTarget' && ev.target?.kind === 'player') out.push(ev.target.id)
        else if (p === 'TriggeredDefendingPlayer' && ev.defender) {
          const d = controllerOfRef(s, ev.defender)
          if (d) out.push(d)
        } else if (ev.playerId) out.push(ev.playerId)
        break
      }
      case 'Remembered':
      case 'RememberedPlayer':
        if (e.r.rememberedPlayer) out.push(e.r.rememberedPlayer)
        break
      case 'RememberedController':
      case 'RememberedOwner':
        for (const id of e.r.remembered) if (s.cards[id]) out.push(p === 'RememberedOwner' ? s.cards[id].owner : s.cards[id].controller)
        break
      case 'EnchantedController': {
        const host = s.cards[e.sourceId]?.attachedTo
        if (host) out.push(s.cards[host].controller)
        break
      }
      case 'DefendingPlayer': {
        const a = s.combat?.attackers.find((x) => x.cardId === e.sourceId)
        if (a) {
          const d = controllerOfRef(s, a.target)
          if (d) out.push(d)
        }
        break
      }
      case 'ActivePlayer':
        out.push(s.activePlayerId)
        break
      default:
        if (p.startsWith('Player.') || p === 'Player') out.push(...alive.filter((x) => matchPlayer(s, x.id, p, { controller: e.controller })).map((x) => x.id))
        else out.push(e.controller)
    }
  }
  return [...new Set(out)].filter((id) => !s.players.find((x) => x.id === id)?.eliminated)
}

/** Cards affected: this ability's targets, else Defined$, else default. */
function affectedCards(e: Env, dflt: 'Self' | 'none' = 'Self'): CardId[] {
  if (hasTargets(e)) return abilityTargets(e).filter((t) => t.kind === 'card').map((t) => t.id)
  return definedCards(e, e.ab.params.Defined, dflt)
}

function affectedPlayers(e: Env, dflt = 'You'): PlayerId[] {
  if (hasTargets(e)) {
    const ts = abilityTargets(e)
    const ps = ts.filter((t) => t.kind === 'player').map((t) => t.id)
    if (ps.length) return ps
    if (e.ab.params.Defined) return definedPlayers(e, e.ab.params.Defined, dflt)
    return ps
  }
  return definedPlayers(e, e.ab.params.Defined, dflt)
}

// ------------------------------------------------------------------ decisions while resolving

function ask(e: Env, slot: string, d: Omit<Decision, 'id'>): DecisionAnswer | 'wait' {
  const s = e.s
  const sk = `ask_${slot}`
  const prevId = e.r.scratch[sk] as string | undefined
  if (prevId && e.r.answers[prevId]) return e.r.answers[prevId]
  const decider = s.players.find((p) => p.id === d.playerId)
  if (!decider || decider.eliminated) return { kind: 'yesNo', yes: false }
  if (!decider.isHuman) {
    const ans = aiAnswer(s, { ...d, id: 'ai' } as Decision, { sourceId: e.sourceId, api: e.ab.api, controller: e.controller, params: e.ab.params })
    const id = `ai${Object.keys(e.r.answers).length}_${slot}`
    e.r.answers[id] = ans
    e.r.scratch[sk] = id
    return ans
  }
  const id = nextId(s, 'd')
  e.r.scratch[sk] = id
  e.r.waiting = id
  s.pending = { ...d, id, sourceCardId: d.sourceCardId ?? e.sourceId } as Decision
  return 'wait'
}

// ------------------------------------------------------------------ conditions & unless costs

function conditionsMet(e: Env): boolean {
  const { s, ab } = e
  const p = ab.params
  const ctx = amountCtx(e)
  if (p.Condition === 'Kicked' && !itemCtx(e.r).kicked) return false
  if (p.Condition === 'NotKicked' && itemCtx(e.r).kicked) return false
  if (p.ConditionCheckSVar) {
    const v = amountBase(s, p.ConditionCheckSVar, e.script, ctx, 0)
    if (!compare(v, p.ConditionSVarCompare ?? 'GE1')) return false
  }
  if (p.ConditionPresent) {
    let pool: CardId[]
    if (p.ConditionDefined) pool = definedCards(e, p.ConditionDefined)
    else pool = s.battlefield
    const n = pool.filter((id) => matchCard(s, id, p.ConditionPresent, ctx)).length
    if (!compare(n, p.ConditionCompare ?? 'GE1')) return false
  }
  if (p.ConditionPlayerTurn === 'True' && s.activePlayerId !== e.controller) return false
  return true
}

/** Returns 'skip' if somebody paid the UnlessCost (effect does not happen). */
function handleUnless(e: Env): 'skip' | 'go' | 'wait' {
  const { s, ab } = e
  const cost = ab.params.UnlessCost
  if (!cost) return 'go'
  let payers: PlayerId[]
  const up = ab.params.UnlessPayer ?? 'TargetedController'
  if (up === 'TargetedController' && ab.api === 'Counter') {
    payers = abilityTargets(e).map((t) => controllerOfRef(s, t)).filter(Boolean) as PlayerId[]
  } else payers = definedPlayers(e, up, 'TargetedController')
  if (!payers.length) return 'go'
  const life = cost.match(/PayLife<(\d+)>/)
  const manaStr = cost.replace(/\w+<[^>]*>/g, '').trim()
  const mana = parseManaCost(/^[\dWUBRGCX ]+$/.test(manaStr) ? manaStr : '')
  for (const pid of payers) {
    const canMana = !manaStr || !!planPayment(s, pid, mana)
    const canLife = !life || player(s, pid).life > Number(life[1])
    if (!canMana || !canLife) continue
    const label = `${manaStr ? `{${manaStr.split(' ').join('}{')}}` : ''}${life ? `${life[1]} Leben` : ''}`
    const a = ask(e, `unless_${pid}`, {
      kind: 'yesNo', playerId: pid, prompt: `${label} zahlen, damit „${cardName(s, e.sourceId)}“ nicht wirkt?`, yesLabel: 'Zahlen', noLabel: 'Nicht zahlen',
    } as Omit<Decision, 'id'>)
    if (a === 'wait') return 'wait'
    if (a.kind === 'yesNo' && a.yes) {
      if (manaStr) {
        const plan = planPayment(s, pid, mana)
        if (!plan) continue
        applyPayment(s, pid, plan, (cid) => sacrifice(s, cid))
      }
      if (life) loseLife(s, pid, Number(life[1]))
      log(s, `${playerName(s, pid)} zahlt ${label}.`, 'info', pid)
      return 'skip'
    }
  }
  return 'go'
}

// ------------------------------------------------------------------ handlers

const ZONE: Record<string, ZoneName> = { Battlefield: 'battlefield', Graveyard: 'graveyard', Hand: 'hand', Library: 'library', Exile: 'exile', Command: 'command', Stack: 'stack' }
const zoneOf = (z: string | undefined, d: ZoneName): ZoneName => (z ? ZONE[z.split(',')[0].trim()] ?? d : d)

function libPos(v: string | undefined, dflt: 'top' | 'bottom'): 'top' | 'bottom' | number {
  if (v === undefined) return dflt
  const n = Number(v)
  if (n === -1) return 'bottom'
  if (n === 0) return 'top'
  return Number.isFinite(n) ? n : dflt
}

function remember(e: Env, ids: CardId[]) {
  for (const id of ids) if (!e.r.remembered.includes(id)) e.r.remembered.push(id)
}

function modifierFrom(e: Env, power: number, toughness: number, kws: string[], until: Modifier['until']): Modifier {
  return { id: nextId(e.s, 'm'), sourceId: e.sourceId, power: power || undefined, toughness: toughness || undefined, addKeywords: kws.length ? kws : undefined, until }
}

function durationOf(v: string | undefined): Modifier['until'] {
  if (!v) return 'eot'
  if (/Permanent/i.test(v)) return 'permanent'
  if (/UntilYourNextTurn|UntilHostLeavesPlay/i.test(v)) return 'nextTurn'
  return 'eot'
}

const H: Record<string, (e: Env) => Result> = {
  Mana(e) {
    const { s, ab } = e
    const pid = definedPlayers(e, ab.params.Defined, 'You')[0] ?? e.controller
    const units = producedUnits(s, pid, ab.params.Produced ?? 'C', amt(e, ab.params.Amount, 1))
    const p = player(s, pid)
    for (const u of units) {
      let col: ManaColor = u[0]
      if (u.length > 1) {
        const a = ask(e, `color${units.indexOf(u)}`, { kind: 'chooseColor', playerId: pid, prompt: 'Welche Farbe?', options: u } as Omit<Decision, 'id'>)
        if (a === 'wait') return 'wait'
        if (a.kind === 'color') col = a.color
      }
      p.manaPool[col]++
    }
    return 'done'
  },

  Draw(e) {
    const n = amt(e, e.ab.params.NumCards, 1)
    for (const pid of affectedPlayers(e, 'You')) {
      const got = drawCards(e.s, pid, n)
      if (got) log(e.s, `${playerName(e.s, pid)} zieht ${got === 1 ? 'eine Karte' : `${got} Karten`}.`, 'info', pid)
    }
    return 'done'
  },

  DealDamage(e) {
    const { s, ab } = e
    const n = amt(e, ab.params.NumDmg, 0)
    const srcSpec = ab.params.DamageSource
    let source = e.sourceId
    if (srcSpec && srcSpec !== 'Self') source = definedCards(e, srcSpec)[0] ?? e.sourceId
    let targets: TargetRef[]
    if (hasTargets(e)) targets = abilityTargets(e)
    else {
      targets = [
        ...definedCards(e, ab.params.Defined).map((id) => ({ kind: 'card' as const, id })),
        ...(ab.params.Defined && /Player|You|Opponent|Targeted|Triggered|Defending|Controller|Owner/.test(ab.params.Defined) ? definedPlayers(e, ab.params.Defined).map((id) => ({ kind: 'player' as const, id })) : []),
      ]
      if (!ab.params.Defined) targets = []
    }
    if (ab.params.DividedAsYouChoose && targets.length > 1) {
      const each = Math.floor(n / targets.length)
      let rest = n - each * targets.length
      for (const t of targets) {
        const d = each + (rest-- > 0 ? 1 : 0)
        dealDamage(s, source, t, d)
      }
    } else {
      for (const t of targets) dealDamage(s, source, t, n)
    }
    if (targets.length) log(s, `${cardName(s, source)} verursacht ${n} Schaden bei ${targets.map((t) => describeTarget(s, t)).join(', ')}.`, 'damage', e.controller, [source])
    return 'done'
  },

  DamageAll(e) {
    const { s, ab } = e
    const n = amt(e, ab.params.NumDmg, 0)
    const ctx = amountCtx(e)
    if (ab.params.ValidCards) for (const id of [...s.battlefield]) if (matchCard(s, id, ab.params.ValidCards, ctx)) dealDamage(s, e.sourceId, { kind: 'card', id }, n)
    if (ab.params.ValidPlayers) for (const p of s.players) if (!p.eliminated && matchPlayer(s, p.id, ab.params.ValidPlayers, ctx)) dealDamage(s, e.sourceId, { kind: 'player', id: p.id }, n)
    log(s, `${cardName(s, e.sourceId)} verursacht ${n} Schaden bei allen.`, 'damage', e.controller, [e.sourceId])
    return 'done'
  },

  GainLife(e) {
    const n = amt(e, e.ab.params.LifeAmount, 1)
    for (const pid of affectedPlayers(e, 'You')) {
      gainLife(e.s, pid, n)
      log(e.s, `${playerName(e.s, pid)} erhält ${n} Leben.`, 'life', pid)
    }
    return 'done'
  },

  LoseLife(e) {
    const n = amt(e, e.ab.params.LifeAmount, 1)
    for (const pid of affectedPlayers(e, 'You')) {
      loseLife(e.s, pid, n)
      log(e.s, `${playerName(e.s, pid)} verliert ${n} Leben.`, 'life', pid)
    }
    return 'done'
  },

  SetLife(e) {
    const n = amt(e, e.ab.params.LifeAmount, 20)
    for (const pid of affectedPlayers(e, 'You')) {
      const p = player(e.s, pid)
      const d = n - p.life
      p.life = n
      emitUi(e.s, { kind: 'life', playerId: pid, delta: d })
    }
    return 'done'
  },

  Poison(e) {
    const n = amt(e, e.ab.params.Num, 1)
    for (const pid of affectedPlayers(e, 'You')) player(e.s, pid).poison += n
    return 'done'
  },

  Destroy(e) {
    const ids = affectedCards(e, 'none')
    const names: string[] = []
    for (const id of ids) {
      const n = cardName(e.s, id)
      if (destroy(e.s, id)) names.push(n)
    }
    if (names.length) log(e.s, `Zerstört: ${names.join(', ')}.`, 'zone', e.controller, ids)
    if (e.ab.params.RememberDestroyed === 'True') remember(e, ids)
    return 'done'
  },

  DestroyAll(e) {
    const { s, ab } = e
    const ctx = amountCtx(e)
    const ids = s.battlefield.filter((id) => matchCard(s, id, ab.params.ValidCards ?? 'Creature', ctx))
    let n = 0
    for (const id of ids) if (destroy(s, id)) n++
    log(s, `${cardName(s, e.sourceId)} zerstört ${n} bleibende Karte${n === 1 ? '' : 'n'}.`, 'zone', e.controller)
    return 'done'
  },

  ChangeZone(e) {
    const { s, ab } = e
    const p = ab.params
    const origin = p.Origin
    const dest = zoneOf(p.Destination, 'battlefield')
    const hidden = !!origin && /Library|Hand/.test(origin) && !p.ValidTgts && !p.Defined
    const ctx = amountCtx(e)
    if (hidden) {
      const searchers = definedPlayers(e, p.DefinedPlayer, 'You')
      const zones = origin!.split(',').map((z) => ZONE[z.trim()]).filter(Boolean) as ZoneName[]
      const num = p.ChangeNum === 'All' ? 999 : amt(e, p.ChangeNum, 1)
      const choices: Record<PlayerId, CardId[]> = {}
      for (const pid of searchers) {
        const pl = player(s, pid)
        const pool: CardId[] = []
        for (const z of zones) pool.push(...((pl as unknown as Record<string, CardId[]>)[z] ?? []))
        const valid = pool.filter((id) => matchCard(s, id, p.ChangeType ?? 'Card', { ...ctx, controller: pid }))
        const mandatory = p.Mandatory === 'True' || (zones.includes('hand') && dest === 'library')
        const max = Math.min(num, valid.length)
        const min = mandatory ? max : 0
        if (p.ChangeNum === 'All') {
          choices[pid] = valid
          continue
        }
        if (!valid.length) {
          choices[pid] = []
          continue
        }
        const purpose = purposeOf(zones, dest)
        const a = ask(e, `search_${pid}`, {
          kind: 'chooseCards',
          playerId: pid,
          prompt: purpose === 'putBack'
            ? `Lege ${max} Karte${max === 1 ? '' : 'n'} zurück auf die Bibliothek.`
            : `Suche ${max === 1 ? 'eine Karte' : `bis zu ${max} Karten`} (${p.ChangeTypeDesc ?? 'passend'}) – ${dest === 'battlefield' ? 'aufs Schlachtfeld' : dest === 'hand' ? 'auf die Hand' : dest === 'graveyard' ? 'in den Friedhof' : 'verschieben'}.`,
          cardIds: valid,
          min,
          max,
          zone: zones[0],
          purpose,
        } as Omit<Decision, 'id'>)
        if (a === 'wait') return 'wait'
        choices[pid] = a.kind === 'cards' ? a.cardIds.filter((id) => valid.includes(id)).slice(0, max) : []
      }
      for (const pid of searchers) {
        const chosen = choices[pid] ?? []
        const sameZone = zones.includes(dest) && dest === 'library'
        for (const id of chosen) {
          if (!sameZone) {
            moveCard(s, id, dest, { tapped: p.Tapped === 'True', position: libPos(p.LibraryPosition, 'top'), controller: p.GainControl === 'True' ? e.controller : undefined, cause: 'effect' })
          }
        }
        if (p.RememberChanged === 'True' || sameZone) remember(e, chosen)
        if (chosen.length && !sameZone) log(s, `${playerName(s, pid)}: ${chosen.map((id) => cardName(s, id)).join(', ')} → ${dest === 'battlefield' ? 'Schlachtfeld' : dest === 'hand' ? 'Hand' : dest === 'library' ? 'Bibliothek' : dest}.`, 'zone', pid, chosen)
        if (zones.includes('library') && p.Shuffle !== 'False') shuffleLibrary(s, pid)
        if (zones.includes('library') && purposeOf(zones, dest) === 'search') fireEvent(s, { mode: 'SearchedLibrary', playerId: pid })
      }
      return 'done'
    }
    const cards = affectedCards(e, 'none')
    const moved: CardId[] = []
    for (const id of cards) {
      const c = s.cards[id]
      if (!c) continue
      if (origin && origin !== 'Any') {
        const allowed = origin.split(',').map((z) => ZONE[z.trim()])
        if (!allowed.includes(c.zone)) continue
      }
      const owner = c.owner
      const ctrlNew = dest === 'battlefield' ? (p.GainControl === 'True' ? e.controller : undefined) : undefined
      moveCard(s, id, dest, { tapped: p.Tapped === 'True', position: libPos(p.LibraryPosition, 'top'), controller: ctrlNew, cause: 'effect' })
      moved.push(id)
      if (dest === 'library' && p.Shuffle === 'True') shuffleLibrary(s, owner)
    }
    if (moved.length) log(s, `${moved.map((id) => cardName(s, id)).join(', ')} → ${dest === 'battlefield' ? 'Schlachtfeld' : dest === 'hand' ? 'Hand' : dest === 'exile' ? 'Exil' : dest === 'library' ? 'Bibliothek' : dest === 'graveyard' ? 'Friedhof' : dest}.`, 'zone', e.controller, moved)
    if (p.RememberChanged === 'True') remember(e, moved)
    return 'done'
  },

  ChangeZoneAll(e) {
    const { s, ab } = e
    const p = ab.params
    const dest = zoneOf(p.Destination, 'graveyard')
    const ctx = amountCtx(e)
    const origins = (p.Origin ?? 'Battlefield').split(',').map((z) => ZONE[z.trim()]).filter(Boolean)
    const players = p.Defined ? definedPlayers(e, p.Defined) : s.players.filter((x) => !x.eliminated).map((x) => x.id)
    const ids: CardId[] = []
    for (const z of origins) {
      if (z === 'battlefield') ids.push(...s.battlefield.filter((id) => players.includes(s.cards[id].controller)))
      else for (const pid of players) ids.push(...((player(s, pid) as unknown as Record<string, CardId[]>)[z] ?? []))
    }
    const valid = ids.filter((id) => matchCard(s, id, p.ChangeType ?? 'Card', ctx))
    for (const id of valid) moveCard(s, id, dest, { position: libPos(p.LibraryPosition, 'top'), cause: 'effect', silent: valid.length > 12 })
    if (dest === 'library' && p.Shuffle !== 'False') for (const pid of players) shuffleLibrary(s, pid)
    if (p.RememberChanged === 'True') remember(e, valid)
    log(s, `${valid.length} Karte${valid.length === 1 ? '' : 'n'} → ${dest === 'hand' ? 'Hand' : dest === 'exile' ? 'Exil' : dest === 'library' ? 'Bibliothek' : dest === 'graveyard' ? 'Friedhof' : dest}.`, 'zone', e.controller)
    return 'done'
  },

  Token(e) {
    const { s, ab } = e
    const p = ab.params
    const scripts = (p.TokenScript ?? '').split(',').map((x) => x.trim()).filter(Boolean)
    if (!scripts.length) {
      warnUnsupported(s, 'Token:noScript', `${cardName(s, e.sourceId)}: Token nicht automatisiert – bitte manuell erstellen.`)
      return 'done'
    }
    const n = amt(e, p.TokenAmount, 1)
    const owners = definedPlayers(e, p.TokenOwner, 'You')
    const created: CardId[] = []
    for (const owner of owners) {
      for (const sc of scripts) {
        const def = s.defs[`token:${sc}`] ?? tokenDefFromText(sc, null)
        created.push(...createTokens(s, owner, def, n, { tapped: p.TokenTapped === 'True' }))
      }
    }
    if (created.length) {
      const name = cardName(s, created[0])
      log(s, `${owners.map((o) => playerName(s, o)).join(', ')} erhält ${created.length}× ${name}.`, 'zone', e.controller, created.slice(0, 5))
    }
    if (p.RememberTokens === 'True') remember(e, created)
    return 'done'
  },

  Investigate(e) {
    const n = amt(e, e.ab.params.Num ?? e.ab.params.Amount, 1)
    const def = e.s.defs['token:c_a_clue_draw'] ?? tokenDefFromText('c_a_clue_draw', null)
    const ids = createTokens(e.s, e.controller, def, n)
    log(e.s, `${playerName(e.s, e.controller)} ermittelt (${ids.length} Hinweis).`, 'zone', e.controller)
    return 'done'
  },

  Pump(e) {
    const { s, ab } = e
    const pa = amt(e, ab.params.NumAtt, 0)
    const pd = amt(e, ab.params.NumDef, 0)
    const kws = (ab.params.KW ?? '').split(/\s*&\s*/).filter(Boolean)
    const until = durationOf(ab.params.Duration)
    const ids = affectedCards(e, 'Self').filter((id) => s.cards[id]?.zone === 'battlefield')
    for (const id of ids) s.cards[id].modifiers.push(modifierFrom(e, pa, pd, kws, until))
    if (ids.length && (pa || pd || kws.length)) log(s, `${ids.map((id) => cardName(s, id)).join(', ')} erhält ${pa || pd ? `${pa >= 0 ? '+' : ''}${pa}/${pd >= 0 ? '+' : ''}${pd}` : ''}${kws.length ? ` ${kws.join(', ')}` : ''}.`, 'info', e.controller, ids)
    return 'done'
  },

  PumpAll(e) {
    const { s, ab } = e
    const pa = amt(e, ab.params.NumAtt, 0)
    const pd = amt(e, ab.params.NumDef, 0)
    const kws = (ab.params.KW ?? '').split(/\s*&\s*/).filter(Boolean)
    const until = durationOf(ab.params.Duration)
    const ctx = amountCtx(e)
    const ids = s.battlefield.filter((id) => matchCard(s, id, ab.params.ValidCards ?? 'Creature.YouCtrl', ctx))
    for (const id of ids) s.cards[id].modifiers.push(modifierFrom(e, pa, pd, kws, until))
    log(s, `${ids.length} Kreatur${ids.length === 1 ? '' : 'en'} erhalten ${pa >= 0 ? '+' : ''}${pa}/${pd >= 0 ? '+' : ''}${pd}${kws.length ? ` und ${kws.join(', ')}` : ''}.`, 'info', e.controller)
    return 'done'
  },

  Debuff(e) {
    const kws = (e.ab.params.Keywords ?? '').split(/\s*&\s*/).filter(Boolean)
    for (const id of affectedCards(e, 'Self')) e.s.cards[id].modifiers.push({ id: nextId(e.s, 'm'), removeKeywords: kws, until: 'eot' })
    return 'done'
  },

  Animate(e) {
    const { s, ab } = e
    const p = ab.params
    const until = durationOf(p.Duration)
    for (const id of affectedCards(e, 'Self')) {
      const c = s.cards[id]
      if (!c || c.zone !== 'battlefield') continue
      c.modifiers.push({
        id: nextId(s, 'm'),
        sourceId: e.sourceId,
        setPower: p.Power !== undefined ? amt(e, p.Power, 0) : undefined,
        setToughness: p.Toughness !== undefined ? amt(e, p.Toughness, 0) : undefined,
        addTypes: p.Types ? p.Types.split(',').map((x) => x.trim()) : undefined,
        addKeywords: p.Keywords ? p.Keywords.split(/\s*&\s*/) : undefined,
        until,
      })
    }
    return 'done'
  },

  PutCounter(e) {
    const { s, ab } = e
    const key = counterKey(ab.params.CounterType ?? 'P1P1')
    const n = amt(e, ab.params.CounterNum, 1)
    const cards = affectedCards(e, 'Self').filter((id) => s.cards[id]?.zone === 'battlefield' || ab.params.ETB === 'True')
    for (const id of cards) addCounters(s, id, key, n)
    if (!hasTargets(e) && ab.params.Defined && /Player|You|Opponent/.test(ab.params.Defined)) {
      for (const pid of definedPlayers(e, ab.params.Defined)) {
        const pl = player(s, pid)
        if (key === 'poison') pl.poison += n
        else pl.counters[key] = (pl.counters[key] ?? 0) + n
      }
    }
    if (cards.length) log(s, `${n}× ${key}-Marke auf ${cards.map((id) => cardName(s, id)).join(', ')}.`, 'info', e.controller, cards)
    return 'done'
  },

  PutCounterAll(e) {
    const { s, ab } = e
    const key = counterKey(ab.params.CounterType ?? 'P1P1')
    const n = amt(e, ab.params.CounterNum, 1)
    const ctx = amountCtx(e)
    const ids = s.battlefield.filter((id) => matchCard(s, id, ab.params.ValidCards ?? 'Creature.YouCtrl', ctx))
    for (const id of ids) addCounters(s, id, key, n)
    log(s, `${n}× ${key}-Marke auf ${ids.length} bleibende Karte${ids.length === 1 ? '' : 'n'}.`, 'info', e.controller)
    return 'done'
  },

  RemoveCounter(e) {
    const { s, ab } = e
    const key = counterKey(ab.params.CounterType ?? 'P1P1')
    for (const id of affectedCards(e, 'Self')) {
      const c = s.cards[id]
      if (!c) continue
      const n = ab.params.CounterNum === 'All' ? c.counters[key] ?? 0 : amt(e, ab.params.CounterNum, 1)
      addCounters(s, id, key, -n)
    }
    return 'done'
  },

  Proliferate(e) {
    const { s } = e
    const me = e.controller
    for (const id of s.battlefield) {
      const c = s.cards[id]
      for (const k of Object.keys(c.counters)) {
        const good = k !== '-1/-1'
        if ((c.controller === me) === good) addCounters(s, id, k, 1)
      }
    }
    for (const p of s.players) {
      if (p.eliminated) continue
      if (p.id !== me && p.poison > 0) p.poison++
      for (const k of Object.keys(p.counters)) if (p.id === me) p.counters[k]++
    }
    log(s, `${playerName(s, me)} vermehrt Marken.`, 'info', me)
    fireEvent(s, { mode: 'Proliferate', playerId: me })
    return 'done'
  },

  Counter(e) {
    const { s } = e
    for (const t of abilityTargets(e)) {
      if (t.kind !== 'stack') continue
      const idx = s.stack.findIndex((x) => x.id === t.id)
      if (idx < 0) continue
      const item = s.stack[idx]
      s.stack.splice(idx, 1)
      emitUi(s, { kind: 'counter', stackId: item.id })
      log(s, `${cardName(s, item.sourceId)} wird neutralisiert.`, 'cast', e.controller, [item.sourceId])
      if (item.kind === 'spell' && !(item.ctx as { copy?: boolean } | undefined)?.copy) {
        const dest = zoneOf(e.ab.params.Destination, 'graveyard')
        const c = s.cards[item.sourceId]
        if (c && c.zone === 'stack') {
          moveCard(s, c.id, c.exileOnLeave ? 'exile' : dest, { cause: 'counter' })
        }
      }
      remember(e, [item.sourceId])
    }
    return 'done'
  },

  Discard(e) {
    const { s, ab } = e
    const n = ab.params.NumCards === 'All' ? 999 : amt(e, ab.params.NumCards, 1)
    const mode = ab.params.Mode ?? 'TgtChoose'
    const players = affectedPlayers(e, 'You')
    const picks: Record<PlayerId, CardId[]> = {}
    for (const pid of players) {
      const hand = [...player(s, pid).hand]
      if (!hand.length) {
        picks[pid] = []
        continue
      }
      if (mode === 'Hand' || n >= hand.length) {
        picks[pid] = hand
        continue
      }
      if (mode === 'Random') {
        const out: CardId[] = []
        const pool = [...hand]
        while (out.length < n && pool.length) out.push(pool.splice(randInt(s, pool.length), 1)[0])
        picks[pid] = out
        continue
      }
      const chooser = /RevealYouChoose|RevealDiscardAll|YouChoose/.test(mode) ? e.controller : pid
      const a = ask(e, `discard_${pid}`, {
        kind: 'chooseCards', playerId: chooser, prompt: `Wähle ${n === 1 ? 'eine Karte' : `${n} Karten`} zum Abwerfen.`, cardIds: hand, min: Math.min(n, hand.length), max: Math.min(n, hand.length), zone: 'hand', purpose: 'discard',
      } as Omit<Decision, 'id'>)
      if (a === 'wait') return 'wait'
      picks[pid] = a.kind === 'cards' ? a.cardIds.filter((id) => hand.includes(id)) : hand.slice(0, n)
    }
    for (const pid of players) {
      const ids = picks[pid] ?? []
      for (const id of ids) moveCard(s, id, 'graveyard', { cause: 'discard' })
      if (ids.length) log(s, `${playerName(s, pid)} wirft ab: ${ids.map((id) => cardName(s, id)).join(', ')}.`, 'zone', pid, ids)
      if (ab.params.RememberDiscarded === 'True') remember(e, ids)
    }
    return 'done'
  },

  Mill(e) {
    const n = amt(e, e.ab.params.NumCards, 1)
    for (const pid of affectedPlayers(e, 'You')) {
      const ids = millCards(e.s, pid, n)
      log(e.s, `${playerName(e.s, pid)} legt ${ids.length} Karte${ids.length === 1 ? '' : 'n'} in den Friedhof.`, 'zone', pid)
      if (e.ab.params.RememberMilled === 'True') remember(e, ids)
    }
    return 'done'
  },

  Sacrifice(e) {
    const { s, ab } = e
    const p = ab.params
    if (p.SacValid === 'Self' || p.SacValid === 'Card.Self' || (!p.SacValid && (!p.Defined || p.Defined === 'Self') && !hasTargets(e))) {
      if (s.cards[e.sourceId]?.zone === 'battlefield') {
        log(s, `${cardName(s, e.sourceId)} wird geopfert.`, 'zone', e.controller, [e.sourceId])
        sacrifice(s, e.sourceId)
      }
      return 'done'
    }
    const n = amt(e, p.Amount, 1)
    const players = affectedPlayers(e, 'You')
    const picks: Record<PlayerId, CardId[]> = {}
    for (const pid of players) {
      const valid = s.battlefield.filter((id) => s.cards[id].controller === pid && matchCard(s, id, p.SacValid ?? 'Creature', { controller: pid, sourceId: e.sourceId }))
      const k = Math.min(n, valid.length)
      if (!k) {
        picks[pid] = []
        continue
      }
      if (k === valid.length) {
        picks[pid] = valid
        continue
      }
      const a = ask(e, `sac_${pid}`, {
        kind: 'chooseCards', playerId: pid, prompt: `Opfere ${k === 1 ? 'eine bleibende Karte' : `${k} bleibende Karten`} (${p.SacValid ?? 'Kreatur'}).`, cardIds: valid, min: k, max: k, zone: 'battlefield', purpose: 'sacrifice',
      } as Omit<Decision, 'id'>)
      if (a === 'wait') return 'wait'
      picks[pid] = a.kind === 'cards' ? a.cardIds.filter((id) => valid.includes(id)).slice(0, k) : valid.slice(0, k)
    }
    for (const pid of players) {
      for (const id of picks[pid] ?? []) {
        log(s, `${playerName(s, pid)} opfert ${cardName(s, id)}.`, 'zone', pid, [id])
        sacrifice(s, id)
      }
      if (p.RememberSacrificed === 'True') remember(e, picks[pid] ?? [])
    }
    return 'done'
  },

  SacrificeAll(e) {
    const { s, ab } = e
    const ctx = amountCtx(e)
    const ids = s.battlefield.filter((id) => matchCard(s, id, ab.params.ValidCards ?? 'Creature', ctx))
    for (const id of ids) sacrifice(s, id)
    log(s, `${ids.length} bleibende Karte${ids.length === 1 ? '' : 'n'} geopfert.`, 'zone', e.controller)
    return 'done'
  },

  Tap(e) {
    for (const id of affectedCards(e, 'Self')) setTapped(e.s, id, true)
    return 'done'
  },
  Untap(e) {
    for (const id of affectedCards(e, 'Self')) setTapped(e.s, id, false)
    return 'done'
  },
  TapAll(e) {
    const ctx = amountCtx(e)
    for (const id of e.s.battlefield) if (matchCard(e.s, id, e.ab.params.ValidCards ?? 'Creature', ctx)) setTapped(e.s, id, true)
    return 'done'
  },
  UntapAll(e) {
    const ctx = amountCtx(e)
    for (const id of e.s.battlefield) if (matchCard(e.s, id, e.ab.params.ValidCards ?? 'Permanent.YouCtrl', ctx)) setTapped(e.s, id, false)
    return 'done'
  },

  Scry(e) {
    const n = amt(e, e.ab.params.ScryNum ?? e.ab.params.Amount, 1)
    return scryLike(e, n, false)
  },
  Surveil(e) {
    const n = amt(e, e.ab.params.Amount ?? e.ab.params.SurveilNum, 1)
    return scryLike(e, n, true)
  },

  Dig(e) {
    const { s, ab } = e
    const p = ab.params
    const pid = definedPlayers(e, p.Defined, 'You')[0] ?? e.controller
    const pl = player(s, pid)
    const n = amt(e, p.DigNum, 1)
    const top = pl.library.slice(0, n)
    if (!top.length) return 'done'
    const ctx = amountCtx(e)
    const valid = top.filter((id) => matchCard(s, id, p.ChangeValid ?? 'Card', ctx))
    const dest1 = zoneOf(p.DestinationZone, 'hand')
    const dest2 = zoneOf(p.DestinationZone2, 'library')
    let chosen: CardId[]
    if (p.ChangeNum === 'All') chosen = valid
    else {
      const num = p.AnyNumber === 'True' ? valid.length : amt(e, p.ChangeNum, 1)
      const max = Math.min(num, valid.length)
      const min = p.Optional === 'True' || p.AnyNumber === 'True' ? 0 : max
      if (!max) chosen = []
      else {
        const a = ask(e, 'dig', {
          kind: 'chooseCards', playerId: e.controller, prompt: `Wähle ${max === 1 ? 'eine Karte' : `bis zu ${max} Karten`} – ${dest1 === 'hand' ? 'auf die Hand' : dest1 === 'battlefield' ? 'aufs Schlachtfeld' : 'verschieben'}.`, cardIds: top, min, max, zone: 'library', reveal: true, purpose: 'dig',
        } as Omit<Decision, 'id'>)
        if (a === 'wait') return 'wait'
        chosen = a.kind === 'cards' ? a.cardIds.filter((id) => valid.includes(id)).slice(0, max) : []
      }
    }
    for (const id of chosen) moveCard(s, id, dest1, { tapped: p.Tapped === 'True', cause: 'effect' })
    const rest = top.filter((id) => !chosen.includes(id) && s.cards[id].zone === 'library')
    if (dest2 === 'library') {
      const pos = libPos(p.LibraryPosition2, 'bottom')
      for (const id of rest) moveCard(s, id, 'library', { position: pos, silent: true })
    } else for (const id of rest) moveCard(s, id, dest2, { cause: 'effect' })
    if (chosen.length) log(s, `${playerName(s, pid)}: ${chosen.map((id) => cardName(s, id)).join(', ')} → ${dest1 === 'hand' ? 'Hand' : dest1 === 'battlefield' ? 'Schlachtfeld' : dest1}.`, 'zone', pid, chosen)
    if (p.RememberChanged === 'True') remember(e, chosen)
    return 'done'
  },

  Fight(e) {
    const { s } = e
    const fighters = [...definedCards(e, e.ab.params.Defined), ...abilityTargets(e).filter((t) => t.kind === 'card').map((t) => t.id)]
      .filter((id, i, arr) => arr.indexOf(id) === i && s.cards[id]?.zone === 'battlefield' && isCreature(s, id))
    if (fighters.length < 2) return 'done'
    const [a, b] = fighters
    const pa = powerOf(s, a)
    const pb = powerOf(s, b)
    dealDamage(s, a, { kind: 'card', id: b }, pa)
    dealDamage(s, b, { kind: 'card', id: a }, pb)
    log(s, `${cardName(s, a)} kämpft gegen ${cardName(s, b)}.`, 'damage', e.controller, [a, b])
    return 'done'
  },

  Attach(e) {
    const { s, ab } = e
    const objs = ab.params.Object ? definedCards(e, ab.params.Object) : [e.sourceId]
    const host = abilityTargets(e).find((t) => t.kind === 'card')?.id ?? definedCards(e, ab.params.Defined)[0]
    if (!host) return 'done'
    for (const o of objs) {
      if (s.cards[o]?.zone !== 'battlefield') continue
      attach(s, o, host)
      log(s, `${cardName(s, o)} wird an ${cardName(s, host)} angelegt.`, 'info', e.controller, [o, host])
    }
    return 'done'
  },

  GainControl(e) {
    const { s, ab } = e
    const newCtrl = ab.params.NewController ? definedPlayers(e, ab.params.NewController)[0] ?? e.controller : e.controller
    for (const id of affectedCards(e, 'none')) {
      const c = s.cards[id]
      if (!c || c.zone !== 'battlefield') continue
      c.controller = newCtrl
      c.summoningSick = true
      if (ab.params.Untap === 'True') c.tapped = false
      if (ab.params.AddKWs) c.modifiers.push({ id: nextId(s, 'm'), addKeywords: ab.params.AddKWs.split(/\s*&\s*/), until: 'eot' })
      if (/EOT|EndOfTurn/.test(ab.params.LoseControl ?? '')) internal(s).controlUntilEot.push({ cardId: id, owner: c.owner })
      log(s, `${playerName(s, newCtrl)} übernimmt die Kontrolle über ${cardName(s, id)}.`, 'info', newCtrl, [id])
    }
    return 'done'
  },

  CopyPermanent(e) {
    const { s, ab } = e
    const n = amt(e, ab.params.NumCopies, 1)
    const created: CardId[] = []
    for (const id of affectedCards(e, 'none')) {
      const def = defOf(s, id)
      created.push(...createTokens(s, e.controller, copyTokenDef(def), n))
    }
    if (created.length) log(s, `${playerName(s, e.controller)} erschafft ${created.length} Kopie(n).`, 'zone', e.controller, created)
    return 'done'
  },

  SetState(e) {
    const { s, ab } = e
    for (const id of definedCards(e, ab.params.Defined, 'Self')) {
      const c = s.cards[id]
      if (!c || !defOf(s, id).back) continue
      if (ab.params.Mode === 'Transform' || ab.params.Mode === 'Flip' || !ab.params.Mode) {
        c.transformed = !c.transformed
        log(s, `${cardName(s, id)} verwandelt sich.`, 'info', c.controller, [id])
      } else if (ab.params.Mode === 'TurnFaceUp' || ab.params.Mode === 'TurnFace') c.faceDown = false
    }
    return 'done'
  },

  Explore(e) {
    const { s } = e
    for (const id of definedCards(e, e.ab.params.Defined, 'Self')) {
      const c = s.cards[id]
      if (!c) continue
      const pl = player(s, c.controller)
      const top = pl.library[0]
      if (!top) continue
      if (characteristics(s, top, true).types.includes('Land')) {
        moveCard(s, top, 'hand', { cause: 'effect' })
        log(s, `${cardName(s, id)} erkundet: ${cardName(s, top)} auf die Hand.`, 'info', c.controller, [id, top])
      } else {
        addCounters(s, id, '+1/+1', 1)
        log(s, `${cardName(s, id)} erkundet und erhält eine +1/+1-Marke.`, 'info', c.controller, [id])
      }
    }
    return 'done'
  },

  Connive(e) {
    const { s } = e
    const ids = definedCards(e, e.ab.params.Defined, 'Self')
    const n = amt(e, e.ab.params.ConniveNum, 1)
    const pid = s.cards[ids[0]]?.controller ?? e.controller
    if (!e.r.scratch.drew) {
      drawCards(s, pid, n)
      e.r.scratch.drew = true
    }
    const hand = player(s, pid).hand
    if (!hand.length) return 'done'
    const a = ask(e, 'connive', { kind: 'chooseCards', playerId: pid, prompt: `Wirf ${n} Karte${n === 1 ? '' : 'n'} ab (Intrige).`, cardIds: [...hand], min: Math.min(n, hand.length), max: Math.min(n, hand.length), zone: 'hand', purpose: 'discard' } as Omit<Decision, 'id'>)
    if (a === 'wait') return 'wait'
    const picks = a.kind === 'cards' ? a.cardIds : hand.slice(0, n)
    let nonland = 0
    for (const id of picks) {
      if (!characteristics(s, id, true).types.includes('Land')) nonland++
      moveCard(s, id, 'graveyard', { cause: 'discard' })
    }
    for (const id of ids) if (nonland) addCounters(s, id, '+1/+1', nonland)
    return 'done'
  },

  DelayedTrigger(e) {
    const { s, ab } = e
    const p = ab.params
    if (p.Mode !== 'Phase' || !p.Execute) {
      warnUnsupported(s, `DelayedTrigger:${p.Mode}`)
      return 'done'
    }
    internal(s).delayedTriggers.push({
      id: nextId(s, 'dt'),
      sourceId: e.sourceId,
      controller: e.controller,
      face: (itemCtx(e.r).face as 0 | 1) ?? 0,
      mode: 'Phase',
      phase: p.Phase,
      fromTurn: p.NextTurn === 'True' ? s.turn + 1 : s.turn,
      validPlayer: p.ValidPlayer === 'You' ? 'You' : p.ValidPlayer === 'Opponent' ? 'Opponent' : 'Player',
      execute: p.Execute,
      remembered: p.RememberObjects ? definedCards(e, p.RememberObjects) : [...e.r.remembered],
    })
    return 'done'
  },

  Shuffle(e) {
    for (const pid of definedPlayers(e, e.ab.params.Defined, 'You')) shuffleLibrary(e.s, pid)
    return 'done'
  },

  ChooseColor(e) {
    const pid = e.controller
    const a = ask(e, 'color', { kind: 'chooseColor', playerId: pid, prompt: 'Wähle eine Farbe.', options: [...WUBRG] } as Omit<Decision, 'id'>)
    if (a === 'wait') return 'wait'
    if (a.kind === 'color') e.r.chosenColor = a.color
    return 'done'
  },

  ChooseType(e) {
    const { s, ab } = e
    if (ab.params.Type && ab.params.Type !== 'Creature') return 'done'
    const pid = definedPlayers(e, ab.params.Defined, 'You')[0] ?? e.controller
    const ranked = creatureTypesByFrequency(s, pid)
    const options = [...new Set([...ranked.slice(0, 11), 'Human', 'Elf', 'Goblin', 'Zombie', 'Vampire', 'Dragon', 'Angel', 'Wizard', 'Soldier'])].slice(0, 16)
    let chosen = ranked[0] ?? 'Human'
    if (player(s, pid).isHuman) {
      const a = ask(e, 'type', { kind: 'chooseOption', playerId: pid, prompt: 'Wähle einen Kreaturentyp.', options } as Omit<Decision, 'id'>)
      if (a === 'wait') return 'wait'
      if (a.kind === 'option' && options[a.index]) chosen = options[a.index]
    }
    const src = s.cards[e.sourceId]
    if (src) src.chosenType = chosen
    log(s, `${playerName(s, pid)} wählt den Kreaturentyp ${chosen}.`, 'info', pid, [e.sourceId])
    return 'done'
  },

  ManaReflected(e) {
    return H.Mana({ ...e, ab: { ...e.ab, params: { ...e.ab.params, Produced: 'Any' } } })
  },

  CopySpellAbility(e) {
    const { s, ab } = e
    const items: StackItem[] = []
    for (const t of abilityTargets(e)) {
      if (t.kind !== 'stack') continue
      const it = s.stack.find((x) => x.id === t.id)
      if (it) items.push(it)
    }
    if (!items.length && ab.params.Defined) {
      const ev = itemCtx(e.r).event as { cardId?: CardId } | undefined
      const it = ev?.cardId ? s.stack.find((x) => x.sourceId === ev.cardId && x.kind === 'spell') : undefined
      if (it) items.push(it)
    }
    const n = Math.min(10, amt(e, ab.params.Amount, 1))
    for (const it of items) {
      if ((it.ctx as { permanent?: boolean } | undefined)?.permanent) {
        warnUnsupported(s, 'copy:permanentSpell', `${cardName(s, it.sourceId)}: Kopien bleibender Zaubersprüche – bitte manuell (Spielstein erschaffen).`)
        continue
      }
      const plain = JSON.parse(JSON.stringify(isDraft(it) ? current(it) : it)) as StackItem
      for (let i = 0; i < n; i++) {
        s.stack.push({ ...plain, id: nextId(s, 'st'), controller: e.controller, description: `Kopie: ${plain.description ?? cardName(s, it.sourceId)}`, ctx: { ...(plain.ctx ?? {}), copy: true } })
      }
      log(s, `${playerName(s, e.controller)} kopiert ${cardName(s, it.sourceId)}${n > 1 ? ` ${n}×` : ''}.`, 'cast', e.controller, [it.sourceId])
    }
    return 'done'
  },

  MultiplyCounter(e) {
    const { s, ab } = e
    const mult = amt(e, ab.params.Multiplier, 2)
    const cards = affectedCards(e, 'Self')
    for (const id of cards) {
      const c = s.cards[id]
      if (!c || c.zone !== 'battlefield') continue
      const keys = ab.params.CounterType ? [counterKey(ab.params.CounterType)] : Object.keys(c.counters)
      for (const k of keys) {
        const have = c.counters[k] ?? 0
        if (have > 0) addCounters(s, id, k, have * (mult - 1))
      }
    }
    if (cards.length) log(s, `Marken auf ${cards.map((id) => cardName(s, id)).join(', ')} werden ver${mult === 2 ? 'doppelt' : `${mult}facht`}.`, 'info', e.controller, cards)
    return 'done'
  },

  ExchangeControl(e) {
    const { s, ab } = e
    let ids = abilityTargets(e).filter((t) => t.kind === 'card').map((t) => t.id)
    if (ab.params.Defined) ids = [...definedCards(e, ab.params.Defined), ...ids]
    ids = ids.filter((id) => s.cards[id]?.zone === 'battlefield').slice(0, 2)
    if (ids.length !== 2) return 'done'
    const [a, b] = ids.map((id) => s.cards[id])
    if (a.controller === b.controller) return 'done'
    ;[a.controller, b.controller] = [b.controller, a.controller]
    a.summoningSick = true
    b.summoningSick = true
    log(s, `${cardName(s, a.id)} und ${cardName(s, b.id)} tauschen die Kontrolle.`, 'info', e.controller, [a.id, b.id])
    return 'done'
  },

  LosesGame(e) {
    const { s, ab } = e
    for (const pid of definedPlayers(e, ab.params.Defined, 'You')) eliminate(s, pid, `verliert durch ${cardName(s, e.sourceId)}`)
    return 'done'
  },

  WinsGame(e) {
    const { s, ab } = e
    const winners = definedPlayers(e, ab.params.Defined, 'You')
    for (const p of s.players) if (!p.eliminated && !winners.includes(p.id)) eliminate(s, p.id, `${cardName(s, e.sourceId)}: ein anderer Spieler gewinnt`)
    return 'done'
  },

  RepeatEach(e) {
    const { s, ab, r } = e
    const sub = ab.params.RepeatSubAbility
    if (!sub) return 'done'
    const keys: string[] = []
    if (ab.params.RepeatPlayers) {
      for (const pid of definedPlayers(e, ab.params.RepeatPlayers, 'Player')) keys.push(`P:${pid}`, `S:${sub}`)
    } else if (ab.params.RepeatCards || ab.params.DefinedCards) {
      const ids = ab.params.DefinedCards
        ? definedCards(e, ab.params.DefinedCards)
        : s.battlefield.filter((id) => matchCard(s, id, ab.params.RepeatCards, amountCtx(e)))
      for (const id of ids) keys.push(`C:${id}`, `S:${sub}`)
    } else {
      const n = amt(e, ab.params.RepeatCount, 1)
      for (let i = 0; i < Math.min(n, 30); i++) keys.push(`S:${sub}`)
    }
    r.scratch.insert = keys.slice(0, 80)
    return 'done'
  },

  Cleanup(e) {
    if (e.ab.params.ClearRemembered === 'True') e.r.remembered = []
    return 'done'
  },
}

// APIs that are fine to skip silently (no visible game effect in our model)
const NOOP = new Set(['Effect', 'TargetOnly', 'StoreSVar', 'PeekAndReveal', 'RearrangeTopOfLibrary', 'Reveal', 'RevealHand', 'Regenerate', 'ChooseCard', 'ChooseNumber', 'ChoosePlayer', 'NameCard', 'Pump.Nothing', 'Protection', 'ProtectionAll', 'AlterAttribute', 'Clone', 'ClearChosen', 'ImmediateTrigger', 'Unattach', 'ReorderZone', 'LookAt', 'Phases', 'Goad', 'Branch'])

function scryLike(e: Env, n: number, surveil: boolean): Result {
  const { s } = e
  const pid = definedPlayers(e, e.ab.params.Defined, 'You')[0] ?? e.controller
  const pl = player(s, pid)
  const top = pl.library.slice(0, n)
  if (!top.length) return 'done'
  const a = ask(e, 'scry', { kind: 'scry', playerId: pid, prompt: surveil ? `Überwachen ${n}: oben lassen oder in den Friedhof.` : `Hellsicht ${n}: oben lassen oder unter die Bibliothek.`, cardIds: top } as Omit<Decision, 'id'>)
  if (a === 'wait') return 'wait'
  let keep = top
  let away: CardId[] = []
  if (a.kind === 'scry') {
    keep = a.top.filter((id) => top.includes(id))
    away = top.filter((id) => !keep.includes(id))
  }
  pl.library = [...keep, ...pl.library.slice(top.length)]
  if (surveil) {
    for (const id of away) {
      pl.library.unshift(id)
      moveCard(s, id, 'graveyard', { cause: 'mill' })
    }
  } else pl.library.push(...away)
  log(s, `${pl.name} ${surveil ? 'überwacht' : 'macht Hellsicht'} ${n}: ${keep.length} oben, ${away.length} ${surveil ? 'in den Friedhof' : 'unten'}.`, 'info', pid)
  return 'done'
}

// ------------------------------------------------------------------ resolution driver

function sourceScript(s: GameState, item: StackItem): ParsedScript | null {
  const face = ((item.ctx ?? {}) as { face?: 0 | 1 }).face ?? 0
  const def = defOf(s, item.sourceId)
  return scriptOf(def, face)
}

/** Begin resolving a stack item (already removed from the stack). */
export function startResolution(s: GameState, item: StackItem): void {
  const ctx = (item.ctx ?? {}) as { key?: string; targetMap?: Record<string, TargetRef[]> }
  const flat = Object.values(ctx.targetMap ?? {}).flat()
  const r: Resolution = {
    item,
    queue: ctx.key ? [ctx.key] : [],
    remembered: [...(((item.ctx ?? {}) as { remembered?: CardId[] }).remembered ?? [])],
    answers: {},
    scratch: {},
    lastTargets: flat,
    isSpell: item.kind === 'spell',
  }
  s.resolving = r
  runResolution(s)
}

/** Continue the current resolution until it waits for a decision or is finished. */
export function runResolution(s: GameState): void {
  const r = s.resolving as Resolution | undefined
  if (!r) return
  const script = sourceScript(s, r.item)
  let guard = 0
  while (r.queue.length && guard++ < 200) {
    const key = r.queue[0]
    if (key.startsWith('P:') || key.startsWith('C:')) {
      // RepeatEach markers: set the remembered object for the following sub ability
      if (key.startsWith('P:')) r.rememberedPlayer = key.slice(2)
      else r.remembered = [key.slice(2)]
      r.queue.shift()
      continue
    }
    const ab = abilityByKey(script, key)
    if (!ab) {
      r.queue.shift()
      continue
    }
    const e: Env = { s, r, ab, key, script, sourceId: r.item.sourceId, controller: r.item.controller }
    let res: Result = 'done'
    const skip = r.scratch.skip === true || !conditionsMet(e)
    if (!skip) {
      // optional effects
      if (ab.params.OptionalDecider || (key === ((r.item.ctx ?? {}) as { key?: string }).key && ((r.item.ctx ?? {}) as { optional?: boolean }).optional)) {
        const decider = ab.params.OptionalDecider ? definedPlayers(e, ab.params.OptionalDecider, 'You')[0] ?? e.controller : e.controller
        const desc = (ab.params.SpellDescription ?? ((r.item.description || '') as string)).replace(/CARDNAME/g, cardName(s, e.sourceId))
        const a = ask(e, 'optional', { kind: 'yesNo', playerId: decider, prompt: `${cardName(s, e.sourceId)}: ${desc || 'Fähigkeit ausführen?'}`, yesLabel: 'Ja', noLabel: 'Nein' } as Omit<Decision, 'id'>)
        if (a === 'wait') return
        if (a.kind === 'yesNo' && !a.yes) {
          r.scratch = {}
          r.queue.shift()
          if (ab.params.SubAbility && ab.api !== 'Charm') r.queue.unshift(`S:${ab.params.SubAbility}`)
          continue
        }
      }
      const u = handleUnless(e)
      if (u === 'wait') return
      if (u === 'go') {
        if (ab.api === 'Charm') {
          const modes = r.item.modes ?? []
          const choices = (ab.params.Choices ?? '').split(',').map((x) => x.trim())
          r.queue.shift()
          const next = modes.map((i) => `S:${choices[i]}`).filter((k) => k !== 'S:undefined')
          if (ab.params.SubAbility) next.push(`S:${ab.params.SubAbility}`)
          r.queue.unshift(...next)
          r.scratch = {}
          continue
        }
        const handler = H[ab.api]
        if (handler) {
          try {
            res = handler(e)
          } catch (err) {
            console.warn('[engine] effect failed', ab.api, err)
            warnUnsupported(s, `error:${ab.api}`, `${cardName(s, e.sourceId)}: Effekt fehlgeschlagen – bitte manuell prüfen.`)
            res = 'done'
          }
        } else if (!NOOP.has(ab.api)) {
          warnUnsupported(s, `api:${ab.api}`, `${cardName(s, e.sourceId)}: „${ab.api}“ nicht automatisiert – bitte manuell.`)
        }
      }
    }
    if (res === 'wait') return
    const targetsHere = abilityTargets(e)
    if (targetsHere.length) r.lastTargets = targetsHere
    const insert = r.scratch.insert as string[] | undefined
    r.scratch = {}
    r.queue.shift()
    if (ab.params.SubAbility && ab.api !== 'Charm') r.queue.unshift(`S:${ab.params.SubAbility}`)
    if (insert?.length) r.queue.unshift(...insert)
  }
  finishResolution(s, r)
}

function finishResolution(s: GameState, r: Resolution): void {
  s.resolving = undefined
  const item = r.item
  if (item.kind === 'spell' && !itemCtx(r).copy) {
    const c = s.cards[item.sourceId]
    if (c && c.zone === 'stack') {
      const def = defOf(s, item.sourceId)
      const face = c.castFace ?? 0
      if (c.exileOnLeave) moveCard(s, c.id, 'exile', { cause: 'resolve', silent: true })
      else if (face === 1 && def.layout === 'adventure') {
        moveCard(s, c.id, 'exile', { cause: 'resolve', silent: true })
        c.onAdventure = true
      } else moveCard(s, c.id, 'graveyard', { cause: 'resolve', silent: true })
    }
  }
  emitUi(s, { kind: 'resolve', stackId: item.id, sourceId: item.sourceId })
}

/** Answer a decision raised during resolution. Returns false if not ours. */
export function answerResolution(s: GameState, decisionId: string, answer: DecisionAnswer): boolean {
  const r = s.resolving as Resolution | undefined
  if (!r || r.waiting !== decisionId) return false
  r.answers[decisionId] = answer
  r.waiting = undefined
  s.pending = null
  runResolution(s)
  return true
}

/** Resolve a permanent spell (creature, artifact, …). */
export function resolvePermanentSpell(s: GameState, item: StackItem): void {
  const c = s.cards[item.sourceId]
  if (!c || c.zone !== 'stack') return
  const ctx = (item.ctx ?? {}) as { aura?: boolean; targetMap?: Record<string, TargetRef[]> }
  if (ctx.aura) {
    const host = ctx.targetMap?.AURA?.[0]
    const hostOk = host && ((host.kind === 'card' && s.cards[host.id]?.zone === 'battlefield') || host.kind === 'player')
    if (!hostOk) {
      moveCard(s, c.id, 'graveyard', { cause: 'resolve' })
      log(s, `${cardName(s, c.id)} hat kein gültiges Ziel mehr.`, 'warn', item.controller, [c.id])
      return
    }
    moveCard(s, c.id, 'battlefield', { controller: item.controller, cause: 'resolve' })
    if (host!.kind === 'card') attach(s, c.id, host!.id)
  } else {
    moveCard(s, c.id, 'battlefield', { controller: item.controller, cause: 'resolve' })
  }
  log(s, `${cardName(s, c.id)} kommt ins Spiel.`, 'zone', item.controller, [c.id])
  emitUi(s, { kind: 'resolve', stackId: item.id, sourceId: item.sourceId })
}

export { isPermanentCard, faceData, svarAbility }
