/**
 * Playing lands, casting spells, activating abilities, putting triggers on the stack and
 * resolving the top of the stack.
 */
import type { CardId, Decision, ForgeAbility, GameState, ParsedScript, PlayerId, StackItem, TargetRef, ZoneName } from './types'
import type { PendingPlay, PendingTrigger } from './internal'
import { cardName, defOf, emitUi, internal, log, nextId, player, playerName, warnUnsupported, apnap } from './util'
import { moveCard, sacrifice, setTapped, addCounters, loseLife } from './core'
import { fireEvent, triggerDescription } from './triggers'
import { abilityTable, keywordArg, scriptOf, spellAbility } from './scripts'
import { abilityByKey, auraRequirement, chainRequirements, charmInfo, legalTargets, mapTargets, stillLegal, describeTarget, type ChainReq } from './targets'
import { addCosts, applyPayment, costToString, maxX, parseAbilityCost, parseManaCost, planPayment, tapSourceForMana, type AbilityCost, type ManaCost } from './mana'
import { characteristics, faceData, hasKeyword, parseTypeLine, permanentsWithStatic } from './views'
import { matchCard } from './filters'
import { amountBase } from './amounts'
import { resolvePermanentSpell, startResolution } from './effects'
import { aiChooseCostCards, aiChooseModes, aiChooseTargets, aiChooseX } from './ai'

export interface PlayOpts {
  targets?: TargetRef[]
  xValue?: number
  modes?: number[]
  alternative?: string
  face?: 0 | 1
  /** chosen cards for additional costs (sacrifice / discard / exile) */
  costCards?: CardId[]
}

export type PlayResult = { error?: string; waiting?: boolean }

// ------------------------------------------------------------------ helpers

export function isMainPhase(s: GameState): boolean {
  return s.step === 'main1' || s.step === 'main2'
}

export function sorceryTiming(s: GameState, pid: PlayerId): boolean {
  return s.activePlayerId === pid && isMainPhase(s) && s.stack.length === 0 && !s.resolving
}

function isHuman(s: GameState, pid: PlayerId): boolean {
  return !!s.players.find((p) => p.id === pid)?.isHuman
}

function sameRef(a: TargetRef, b: TargetRef) {
  return a.kind === b.kind && a.id === b.id
}

function setPendingPlay(s: GameState, pp: PendingPlay, d: Omit<Decision, 'id'>): PlayResult {
  const id = nextId(s, 'd')
  internal(s).pendingPlay = pp
  s.pending = { ...d, id } as Decision
  return { waiting: true }
}

function forcedTargets(reqs: ChainReq[]): TargetRef[] | null {
  // all requirements have exactly as many legal targets as they need → no real choice
  const out: TargetRef[] = []
  for (const r of reqs) {
    if (r.req.legal.length > r.req.min || r.req.min === 0) return null
    out.push(...r.req.legal)
  }
  return out
}

// ------------------------------------------------------------------ casting

export interface CastInfo {
  face: 0 | 1
  script: ParsedScript | null
  spell: { ability: ForgeAbility; index: number } | null
  key?: string
  types: string[]
  subtypes: string[]
  permanent: boolean
  aura: boolean
  cost: ManaCost
  tax: number
  fromZone: ZoneName
  charm: { options: string[]; min: number; max: number } | null
  instantSpeed: boolean
  alternative?: string
}

function faceCost(s: GameState, cid: CardId, face: 0 | 1): string {
  const def = defOf(s, cid)
  if (face === 1 && def.back) return def.back.manaCost
  return (def.manaCost ?? '').split(' // ')[0]
}

const COST_MODES = ['ReduceCost', 'RaiseCost', 'CastWithFlash']

/** Cost reducers / raisers (ReduceCost, RaiseCost) and "cast as though it had flash" statics. */
function staticCastMods(s: GameState, pid: PlayerId, cid: CardId): { reduce: number; raise: number; flash: boolean } {
  const out = { reduce: 0, raise: 0, flash: false }
  const sources = [...permanentsWithStatic(s, COST_MODES), cid]
  for (const sid of sources) {
    const src = s.cards[sid]
    if (!src) continue
    const script = faceData(s, sid).script
    if (!script?.statics.length) continue
    for (const st of script.statics) {
      const mode = st.Mode
      if (mode !== 'ReduceCost' && mode !== 'RaiseCost' && mode !== 'CastWithFlash') continue
      const onBattlefield = src.zone === 'battlefield'
      if (!onBattlefield && !(sid === cid && /All|Hand|Stack/.test(st.EffectZone ?? ''))) continue
      const ctrl = onBattlefield ? src.controller : pid
      if (st.Type && !/Spell/.test(st.Type)) continue
      const who = st.Activator ?? st.Caster
      if (who === 'You' && pid !== ctrl) continue
      if (who === 'Opponent' && pid === ctrl) continue
      if (st.ValidCard && !matchCard(s, cid, st.ValidCard, { controller: ctrl, sourceId: sid })) continue
      if (mode === 'CastWithFlash') {
        out.flash = true
        continue
      }
      const n = amountBase(s, st.Amount ?? '1', script, { controller: ctrl, sourceId: sid }, 1)
      if (mode === 'ReduceCost') out.reduce += Math.max(0, n)
      else out.raise += Math.max(0, n)
    }
  }
  return out
}

/** Static checks for casting a card (zone, face, costs) – no timing / payment check. */
export function castInfo(s: GameState, pid: PlayerId, cid: CardId, faceIn?: 0 | 1, alternative?: string): CastInfo | { error: string } {
  const c = s.cards[cid]
  if (!c) return { error: 'Unbekannte Karte.' }
  const def = defOf(s, cid)
  const face: 0 | 1 = faceIn === 1 && def.back && ['modal_dfc', 'adventure', 'split'].includes(def.layout) ? 1 : 0
  const p = player(s, pid)
  let fromZone: ZoneName
  if (c.zone === 'hand' && p.hand.includes(cid)) fromZone = 'hand'
  else if (c.zone === 'command' && c.isCommander && c.owner === pid) fromZone = 'command'
  else if (c.zone === 'exile' && c.onAdventure && c.owner === pid && face === 0) fromZone = 'exile'
  else if (c.zone === 'graveyard' && c.owner === pid && alternative === 'flashback') fromZone = 'graveyard'
  else return { error: 'Diese Karte kann von hier nicht gewirkt werden.' }
  if (c.isToken) return { error: 'Spielsteine können nicht gewirkt werden.' }
  const script = scriptOf(def, face)
  const typeLine = face === 1 && def.back ? def.back.typeLine : def.typeLine
  const tl = parseTypeLine(typeLine)
  if (tl.types.includes('Land')) return { error: 'Länder werden gespielt, nicht gewirkt.' }
  let cost = parseManaCost(faceCost(s, cid, face))
  if (alternative === 'flashback') {
    const fb = keywordArg(script, 'Flashback')
    if (fb === undefined) return { error: 'Diese Karte hat kein Rückblende.' }
    cost = parseManaCost(fb.replace(/\w+<[^>]*>/g, '').trim())
    if (/<|Sac|Discard|Exile/.test(fb)) return { error: 'Rückblende-Kosten nicht automatisiert – bitte manuell.' }
  } else if (alternative === 'overload') {
    const ov = keywordArg(script, 'Overload')
    if (ov === undefined) return { error: 'Diese Karte hat keine Überladung.' }
    cost = parseManaCost(ov)
  } else if (alternative === 'kicker') {
    const k = keywordArg(script, 'Kicker')
    if (k === undefined || /<|Sac|Discard/.test(k)) return { error: 'Kicker nicht verfügbar.' }
    cost = addCosts(cost, parseManaCost(k.split(':')[0]))
  }
  const tax = fromZone === 'command' ? 2 * (p.commanderCasts[cid] ?? 0) : 0
  if (tax) cost = { ...cost, generic: cost.generic + tax }
  const mods = staticCastMods(s, pid, cid)
  if (mods.raise || mods.reduce) cost = { ...cost, generic: Math.max(0, cost.generic + mods.raise - mods.reduce) }
  const permanent = !tl.types.includes('Instant') && !tl.types.includes('Sorcery')
  const aura = tl.subtypes.includes('Aura')
  const spell = spellAbility(script)
  const instantSpeed = tl.types.includes('Instant') || !!script?.keywords.some((k) => k === 'Flash') || def.keywords.includes('Flash') || mods.flash
  const key = spell && !aura ? `A:${spell.index}` : undefined
  const charm = key ? charmInfo(script, key) : null
  return { face, script, spell, key, types: tl.types, subtypes: tl.subtypes, permanent, aura, cost, tax, fromZone, charm, instantSpeed, alternative }
}

export function canCastTiming(s: GameState, pid: PlayerId, info: CastInfo): boolean {
  if (s.priorityPlayerId !== pid || s.pending || s.resolving) return false
  if (info.instantSpeed) return true
  return sorceryTiming(s, pid)
}

/** Target requirements of a spell (aura host or ability chain). */
export function castRequirements(s: GameState, pid: PlayerId, cid: CardId, info: CastInfo, modes?: number[]): ChainReq[] {
  if (info.alternative === 'overload') return []
  if (info.aura) {
    if (info.spell && info.spell.ability.api === 'Attach' && info.spell.ability.params.ValidTgts) {
      const ab = info.spell.ability
      const legal = legalTargets(s, ab, pid, cid)
      return [{ key: 'AURA', ability: ab, filter: ab.params.ValidTgts, req: { prompt: 'Woran soll die Aura angelegt werden?', min: 1, max: 1, legal } }]
    }
    const r = auraRequirement(s, info.script, pid, cid)
    return r ? [r] : []
  }
  if (!info.key) return []
  if (info.charm && !modes) return []
  return chainRequirements(s, info.script, info.key, pid, cid, modes)
}

export function castSpell(s: GameState, pid: PlayerId, cid: CardId, opts: PlayOpts): PlayResult {
  const infoOrErr = castInfo(s, pid, cid, opts.face, opts.alternative)
  if ('error' in infoOrErr) return infoOrErr
  const info = infoOrErr
  if (!canCastTiming(s, pid, info)) {
    if (s.priorityPlayerId !== pid) return { error: 'Du hast gerade keine Priorität.' }
    return { error: 'Das geht nur in deiner Hauptphase bei leerem Stapel.' }
  }
  const human = isHuman(s, pid)
  const base: PendingPlay = { kind: 'cast', playerId: pid, cardId: cid, targets: opts.targets, modes: opts.modes, xValue: opts.xValue, alternative: opts.alternative, face: opts.face, waitingFor: 'targets' }
  // modes
  let modes = opts.modes
  if (info.charm) {
    if (!modes || !modes.length) {
      if (human) {
        return setPendingPlay(s, { ...base, waitingFor: 'modes' }, { kind: 'chooseMode', playerId: pid, prompt: `${cardName(s, cid)}: Modus wählen`, options: info.charm.options, min: info.charm.min, max: info.charm.max, sourceCardId: cid } as Omit<Decision, 'id'>)
      }
      modes = aiChooseModes(s, pid, cid, info.script, info.key!, info.charm)
    }
    modes = [...new Set(modes)].filter((m) => m >= 0 && m < info.charm!.options.length)
    if (modes.length < info.charm.min || modes.length > info.charm.max) return { error: 'Ungültige Modus-Auswahl.' }
  }
  // X
  let xValue = opts.xValue
  if (info.cost.x > 0 && xValue === undefined) {
    const mx = maxX(s, pid, info.cost)
    if (human) {
      return setPendingPlay(s, { ...base, modes, waitingFor: 'x' }, { kind: 'chooseNumber', playerId: pid, prompt: `${cardName(s, cid)}: Wert für X wählen`, min: 0, max: mx, sourceCardId: cid } as Omit<Decision, 'id'>)
    }
    xValue = aiChooseX(s, pid, cid, mx)
  }
  xValue = Math.max(0, xValue ?? 0)
  // targets
  const reqs = castRequirements(s, pid, cid, info, modes)
  for (const r of reqs) if (r.req.min > 0 && r.req.legal.length === 0) return { error: 'Keine gültigen Ziele.' }
  let targetMap: Record<string, TargetRef[]> = {}
  if (reqs.length) {
    let flat = opts.targets
    if (!flat || (!flat.length && reqs.some((r) => r.req.min > 0))) {
      const forced = forcedTargets(reqs)
      if (forced) flat = forced
      else if (human) {
        return setPendingPlay(s, { ...base, modes, xValue, waitingFor: 'targets' }, { kind: 'chooseTargets', playerId: pid, prompt: `${cardName(s, cid)}: Ziele wählen`, requirements: reqs.map((r) => r.req), sourceCardId: cid } as Omit<Decision, 'id'>)
      } else flat = aiChooseTargets(s, pid, cid, reqs)
    }
    const m = mapTargets(reqs, flat)
    if (!m.ok) return { error: m.error ?? 'Ungültige Ziele.' }
    targetMap = m.map
  }
  // payment
  const plan = planPayment(s, pid, info.cost, xValue)
  if (!plan) return { error: 'Nicht genug Mana.' }
  applyPayment(s, pid, plan, (id) => sacrifice(s, id))
  const p = player(s, pid)
  internal(s).pendingPlay = undefined
  if (info.fromZone === 'command') p.commanderCasts[cid] = (p.commanderCasts[cid] ?? 0) + 1
  moveCard(s, cid, 'stack', { cause: 'cast', silent: true })
  const c = s.cards[cid]
  c.castFace = info.face
  c.cast = { by: pid, from: info.fromZone, kicked: opts.alternative === 'kicker' || undefined }
  if (opts.alternative === 'flashback') c.exileOnLeave = true
  const flat = Object.values(targetMap).flat()
  const name = cardName(s, cid)
  const faceName = info.face === 1 ? defOf(s, cid).back?.name ?? name : name
  const item: StackItem = {
    id: nextId(s, 'st'),
    kind: 'spell',
    sourceId: cid,
    controller: pid,
    abilityIndex: info.spell?.index,
    targets: flat,
    xValue: info.cost.x ? xValue : undefined,
    modes,
    description: faceName,
    ctx: {
      key: info.key,
      targetMap,
      face: info.face,
      aura: info.aura || undefined,
      permanent: info.permanent || undefined,
      overload: opts.alternative === 'overload' || undefined,
      kicked: opts.alternative === 'kicker' || undefined,
    },
  }
  s.stack.push(item)
  const costStr = costToString(info.cost, info.cost.x ? xValue : undefined)
  log(s, `${playerName(s, pid)} wirkt ${faceName}${flat.length ? ` → ${flat.map((t) => describeTarget(s, t)).join(', ')}` : ''} (${costStr}).`, 'cast', pid, [cid])
  emitUi(s, { kind: 'cast', playerId: pid, cardId: cid })
  const ii = internal(s)
  ii.spellsThisTurn[pid] = (ii.spellsThisTurn[pid] ?? 0) + 1
  const st = s.stats[pid]
  if (st) st.spellsCast++
  fireEvent(s, { mode: 'SpellCast', cardId: cid, playerId: pid, activator: pid, castNumber: ii.spellsThisTurn[pid], targets: flat })
  fireTargeted(s, item)
  s.priorityPlayerId = pid
  s.passed = []
  return {}
}

// ------------------------------------------------------------------ lands

export function canPlayLandNow(s: GameState, pid: PlayerId): boolean {
  const p = player(s, pid)
  return s.priorityPlayerId === pid && !s.pending && sorceryTiming(s, pid) && p.landsPlayedThisTurn < p.maxLandsPerTurn
}

export function landFaces(s: GameState, cid: CardId): (0 | 1)[] {
  const def = defOf(s, cid)
  const out: (0 | 1)[] = []
  if (parseTypeLine(def.typeLine).types.includes('Land')) out.push(0)
  if (def.back && def.layout === 'modal_dfc' && parseTypeLine(def.back.typeLine).types.includes('Land')) out.push(1)
  return out
}

export function playLand(s: GameState, pid: PlayerId, cid: CardId, faceIn?: 0 | 1): PlayResult {
  const c = s.cards[cid]
  const p = player(s, pid)
  if (!c || c.zone !== 'hand' || !p.hand.includes(cid)) return { error: 'Die Karte ist nicht auf deiner Hand.' }
  const faces = landFaces(s, cid)
  if (!faces.length) return { error: 'Das ist kein Land.' }
  const face = faceIn !== undefined && faces.includes(faceIn) ? faceIn : faces[0]
  if (s.activePlayerId !== pid) return { error: 'Länder nur im eigenen Zug.' }
  if (!isMainPhase(s) || s.stack.length) return { error: 'Länder nur in der Hauptphase bei leerem Stapel.' }
  if (p.landsPlayedThisTurn >= p.maxLandsPerTurn) return { error: 'Du hast in diesem Zug schon ein Land gespielt.' }
  if (s.priorityPlayerId !== pid) return { error: 'Du hast gerade keine Priorität.' }
  c.castFace = face
  moveCard(s, cid, 'battlefield', { cause: 'effect' })
  c.castFace = face
  p.landsPlayedThisTurn++
  log(s, `${p.name} spielt ${cardName(s, cid)}.`, 'zone', pid, [cid])
  fireEvent(s, { mode: 'LandPlayed', cardId: cid, playerId: pid })
  s.passed = []
  return {}
}

// ------------------------------------------------------------------ activated abilities

export interface ActivationInfo {
  ability: ForgeAbility
  script: ParsedScript | null
  cost: AbilityCost
  key: string
  zone: ZoneName
  isMana: boolean
  loyalty: boolean
}

function activationZone(ab: ForgeAbility): ZoneName {
  const z = ab.params.ActivationZone
  if (z === 'Hand') return 'hand'
  if (z === 'Graveyard') return 'graveyard'
  if (z === 'Exile') return 'exile'
  if (z === 'Command') return 'command'
  return 'battlefield'
}

/** Check whether an ability can be activated right now (timing + costs, not targets). */
export function activationInfo(s: GameState, pid: PlayerId, cid: CardId, idx: number): ActivationInfo | { error: string } {
  const c = s.cards[cid]
  if (!c) return { error: 'Unbekannte Karte.' }
  const fd = faceData(s, cid)
  const script = fd.script
  const ab = abilityTable(script)[idx]
  if (!ab || ab.kind !== 'AB') return { error: 'Diese Fähigkeit gibt es nicht.' }
  const zone = activationZone(ab)
  if (c.zone !== zone) return { error: 'Die Fähigkeit kann von hier nicht aktiviert werden.' }
  if (zone === 'battlefield' ? c.controller !== pid : c.owner !== pid) return { error: 'Das ist nicht deine Karte.' }
  const isMana = (ab.api === 'Mana' || ab.api === 'ManaReflected') && zone === 'battlefield' && !ab.params.ValidTgts
  const cost = parseAbilityCost(ab.params.Cost ?? '')
  if (cost.unsupported.length) return { error: `Kosten (${cost.unsupported.join(', ')}) nicht automatisiert – bitte manuell.` }
  const loyalty = ab.params.Planeswalker === 'True' || (/Planeswalker/.test(fd.typeLine) && cost.counters.some((x) => x.type === 'loyalty'))
  if (!isMana) {
    if (s.priorityPlayerId !== pid || s.pending || s.resolving) return { error: 'Du hast gerade keine Priorität.' }
    if ((ab.params.SorcerySpeed === 'True' || loyalty) && !sorceryTiming(s, pid)) return { error: 'Nur in deiner Hauptphase bei leerem Stapel.' }
    if (ab.params.PlayerTurn === 'True' && s.activePlayerId !== pid) return { error: 'Nur in deinem Zug.' }
    if (loyalty && c.activatedThisTurn) return { error: 'Pro Zug nur eine Loyalitätsfähigkeit.' }
    const limit = ab.params.ActivationLimit ? Number(ab.params.ActivationLimit) : undefined
    if (limit !== undefined && (c.abilityUses?.[idx] ?? 0) >= limit) return { error: 'Diese Fähigkeit wurde in diesem Zug schon aktiviert.' }
  }
  if (cost.tap) {
    if (c.tapped) return { error: 'Die Karte ist getappt.' }
    if (characteristics(s, cid).types.includes('Creature') && c.summoningSick && !hasKeyword(s, cid, 'haste')) return { error: 'Einsatzverzögerung – die Kreatur kann noch nicht tappen.' }
  }
  if (cost.untap && !c.tapped) return { error: 'Die Karte ist nicht getappt.' }
  for (const ct of cost.counters) if (ct.delta < 0 && (c.counters[ct.type] ?? 0) < -ct.delta) return { error: 'Nicht genug Marken.' }
  if (cost.payLife && player(s, pid).life < cost.payLife) return { error: 'Nicht genug Leben.' }
  if (cost.sacrificeOther && costCandidates(s, pid, cid, 'sac', cost).length < cost.sacrificeOther.count) return { error: 'Nichts zum Opfern.' }
  if (cost.discard && !/CARDNAME/.test(cost.discard.type) && costCandidates(s, pid, cid, 'discard', cost).length < Math.min(1, cost.discard.count)) return { error: 'Keine Karte zum Abwerfen.' }
  if (cost.exile && cost.exile.zone === 'graveyard' && costCandidates(s, pid, cid, 'exile', cost).length < cost.exile.count) return { error: 'Nicht genug Karten im Friedhof.' }
  return { ability: ab, script, cost, key: `A:${idx}`, zone, isMana, loyalty }
}

function costCandidates(s: GameState, pid: PlayerId, cid: CardId, what: 'sac' | 'discard' | 'exile', cost: AbilityCost): CardId[] {
  const p = player(s, pid)
  const ctx = { controller: pid, sourceId: cid }
  if (what === 'sac') {
    const type = cost.sacrificeOther!.type.replace(/\.Other|\+Other/g, '')
    const other = /Other/.test(cost.sacrificeOther!.type)
    return s.battlefield.filter((id) => s.cards[id].controller === pid && (!other || id !== cid) && matchCard(s, id, type, ctx))
  }
  if (what === 'discard') return p.hand.filter((id) => id !== cid && matchCard(s, id, cost.discard!.type === 'Hand' ? 'Card' : cost.discard!.type, ctx))
  return p.graveyard.filter((id) => id !== cid && matchCard(s, id, cost.exile!.type, ctx))
}

function neededCostCards(s: GameState, pid: PlayerId, cid: CardId, cost: AbilityCost): { what: 'sac' | 'discard' | 'exile'; count: number; options: CardId[] } | null {
  if (cost.sacrificeOther) return { what: 'sac', count: cost.sacrificeOther.count, options: costCandidates(s, pid, cid, 'sac', cost) }
  if (cost.discard && !/CARDNAME/.test(cost.discard.type) && cost.discard.type !== 'Hand') return { what: 'discard', count: cost.discard.count, options: costCandidates(s, pid, cid, 'discard', cost) }
  if (cost.exile && cost.exile.zone === 'graveyard') return { what: 'exile', count: cost.exile.count, options: costCandidates(s, pid, cid, 'exile', cost) }
  return null
}

export function activateAbility(s: GameState, pid: PlayerId, cid: CardId, idx: number, opts: PlayOpts): PlayResult {
  const infoOrErr = activationInfo(s, pid, cid, idx)
  if ('error' in infoOrErr) return infoOrErr
  const info = infoOrErr
  if (info.isMana) {
    const r = tapSourceForMana(s, pid, cid)
    if (!r.ok) return { error: r.error }
    if (r.sacrifice) sacrifice(s, cid)
    return {}
  }
  const human = isHuman(s, pid)
  const base: PendingPlay = { kind: 'activate', playerId: pid, cardId: cid, abilityIndex: idx, targets: opts.targets, xValue: opts.xValue, waitingFor: 'targets' }
  const ab = info.ability
  const mana = info.cost.mana
  // additional cost choices
  let costCards = opts.costCards
  const need = neededCostCards(s, pid, cid, info.cost)
  if (need && (!costCards || costCards.length < need.count)) {
    if (need.options.length === need.count) costCards = need.options
    else if (human) {
      const verb = need.what === 'sac' ? 'opfern' : need.what === 'discard' ? 'abwerfen' : 'ins Exil schicken'
      return setPendingPlay(s, { ...base, waitingFor: 'cost' as PendingPlay['waitingFor'] }, {
        kind: 'chooseCards', playerId: pid, prompt: `Kosten: ${need.count} Karte${need.count === 1 ? '' : 'n'} ${verb}`, cardIds: need.options, min: need.count, max: need.count,
        zone: need.what === 'sac' ? 'battlefield' : need.what === 'discard' ? 'hand' : 'graveyard', purpose: need.what === 'sac' ? 'sacrifice' : need.what === 'discard' ? 'discard' : 'exile', sourceCardId: cid,
      } as Omit<Decision, 'id'>)
    } else costCards = aiChooseCostCards(s, pid, need.what, need.options, need.count)
  }
  // X
  let xValue = opts.xValue
  if (mana.x > 0 && xValue === undefined) {
    const mx = maxX(s, pid, mana)
    if (human) return setPendingPlay(s, { ...base, waitingFor: 'x' }, { kind: 'chooseNumber', playerId: pid, prompt: 'Wert für X wählen', min: 0, max: mx, sourceCardId: cid } as Omit<Decision, 'id'>)
    xValue = aiChooseX(s, pid, cid, mx)
  }
  xValue = Math.max(0, xValue ?? 0)
  // targets
  const reqs = chainRequirements(s, info.script, info.key, pid, cid)
  for (const r of reqs) if (r.req.min > 0 && r.req.legal.length === 0) return { error: 'Keine gültigen Ziele.' }
  let targetMap: Record<string, TargetRef[]> = {}
  if (reqs.length) {
    let flat = opts.targets
    if (!flat || (!flat.length && reqs.some((r) => r.req.min > 0))) {
      const forced = forcedTargets(reqs)
      if (forced) flat = forced
      else if (human) {
        return setPendingPlay(s, { ...base, xValue, costCards, waitingFor: 'targets' } as PendingPlay, { kind: 'chooseTargets', playerId: pid, prompt: `${cardName(s, cid)}: Ziele wählen`, requirements: reqs.map((r) => r.req), sourceCardId: cid } as Omit<Decision, 'id'>)
      } else flat = aiChooseTargets(s, pid, cid, reqs)
    }
    const m = mapTargets(reqs, flat)
    if (!m.ok) return { error: m.error ?? 'Ungültige Ziele.' }
    targetMap = m.map
  }
  // pay
  const plan = planPayment(s, pid, mana, xValue, { exclude: info.cost.tap ? [cid] : [] })
  if (!plan) return { error: 'Nicht genug Mana.' }
  internal(s).pendingPlay = undefined
  applyPayment(s, pid, plan, (id) => sacrifice(s, id))
  const c = s.cards[cid]
  if (info.cost.tap) setTapped(s, cid, true)
  if (info.cost.untap) setTapped(s, cid, false)
  for (const ct of info.cost.counters) addCounters(s, cid, ct.type, ct.delta)
  if (info.cost.payLife) loseLife(s, pid, info.cost.payLife)
  if (need && costCards) {
    for (const id of costCards.slice(0, need.count)) {
      if (need.what === 'sac') sacrifice(s, id)
      else if (need.what === 'discard') moveCard(s, id, 'graveyard', { cause: 'discard' })
      else moveCard(s, id, 'exile', { cause: 'cost' })
    }
  }
  if (info.cost.discard && /CARDNAME/.test(info.cost.discard.type)) moveCard(s, cid, 'graveyard', { cause: 'discard' })
  if (info.cost.discard && info.cost.discard.type === 'Hand') for (const id of [...player(s, pid).hand]) moveCard(s, id, 'graveyard', { cause: 'discard' })
  if (info.cost.sacrificeSelf && s.cards[cid].zone === 'battlefield') {
    if (info.cost.exile?.zone === 'battlefield') moveCard(s, cid, 'exile', { cause: 'cost' })
    else sacrifice(s, cid)
  }
  if (info.loyalty) c.activatedThisTurn = true
  c.abilityUses = { ...(c.abilityUses ?? {}), [idx]: (c.abilityUses?.[idx] ?? 0) + 1 }
  const flat = Object.values(targetMap).flat()
  const desc = (ab.params.SpellDescription ?? ab.params.StackDescription ?? 'Fähigkeit').replace(/CARDNAME/g, cardName(s, cid))
  const item: StackItem = {
    id: nextId(s, 'st'),
    kind: 'ability',
    sourceId: cid,
    controller: pid,
    abilityIndex: idx,
    targets: flat,
    xValue: mana.x ? xValue : undefined,
    description: desc,
    ctx: { key: info.key, targetMap, face: faceData(s, cid).face },
  }
  s.stack.push(item)
  log(s, `${playerName(s, pid)} aktiviert ${cardName(s, cid)}: ${desc}${flat.length ? ` → ${flat.map((t) => describeTarget(s, t)).join(', ')}` : ''}`, 'ability', pid, [cid])
  fireEvent(s, { mode: 'AbilityCast', cardId: cid, playerId: pid, activator: pid })
  if (ab.raw.startsWith('synthetic:cycling')) fireEvent(s, { mode: 'Cycled', cardId: cid, playerId: pid })
  fireTargeted(s, item)
  s.priorityPlayerId = pid
  s.passed = []
  return {}
}

/** "Becomes the target" events for every object and player a new stack item targets. */
function fireTargeted(s: GameState, item: StackItem): void {
  const seen = new Set<string>()
  for (const t of item.targets ?? []) {
    if (seen.has(`${t.kind}:${t.id}`)) continue
    seen.add(`${t.kind}:${t.id}`)
    if (t.kind === 'card') fireEvent(s, { mode: 'BecomesTarget', cardId: t.id, sourceId: item.sourceId, activator: item.controller, spell: item.kind === 'spell' })
    else if (t.kind === 'player') fireEvent(s, { mode: 'BecomesTarget', playerId: t.id, sourceId: item.sourceId, activator: item.controller, spell: item.kind === 'spell' })
  }
}

// ------------------------------------------------------------------ triggers

/** Put one pending trigger on the stack. Returns 'wait' if a human decision is needed. */
export function putTriggerOnStack(s: GameState, pt: PendingTrigger, chosen?: { targets?: TargetRef[]; modes?: number[] }): 'done' | 'wait' {
  const def = defOf(s, pt.sourceId)
  const script = scriptOf(def, pt.face)
  const t = pt.triggerIndex >= 0 ? script?.triggers[pt.triggerIndex] : undefined
  const exec = pt.execute ?? t?.Execute
  if (!exec || !script) return 'done'
  const key = `S:${exec}`
  const ab = abilityByKey(script, key)
  if (!ab) {
    warnUnsupported(s, 'trigger:missingExecute')
    return 'done'
  }
  const human = isHuman(s, pt.controller)
  let modes = chosen?.modes
  const charm = charmInfo(script, key)
  if (charm && (!modes || !modes.length)) {
    if (human) {
      const id = nextId(s, 'd')
      internal(s).pendingPlay = { kind: 'trigger' as PendingPlay['kind'], playerId: pt.controller, cardId: pt.sourceId, waitingFor: 'modes', trigger: pt } as PendingPlay
      s.pending = { kind: 'chooseMode', id, playerId: pt.controller, prompt: `${cardName(s, pt.sourceId)}: Modus wählen`, options: charm.options, min: charm.min, max: charm.max, sourceCardId: pt.sourceId }
      return 'wait'
    }
    modes = aiChooseModes(s, pt.controller, pt.sourceId, script, key, charm)
  }
  const extra = { triggeredCardId: pt.event.cardId, remembered: pt.remembered }
  const reqs = chainRequirements(s, script, key, pt.controller, pt.sourceId, modes, extra)
  const desc = triggerDescription(s, pt) || cardName(s, pt.sourceId)
  if (reqs.some((r) => r.req.min > 0 && r.req.legal.length === 0)) {
    // a mandatory target is missing → the trigger is removed (unless parts without targets exist)
    if (reqs.every((r) => r.req.legal.length === 0) && reqs.length === chainTargetCount(script, key, modes)) {
      log(s, `${cardName(s, pt.sourceId)}: keine gültigen Ziele – Fähigkeit entfällt.`, 'ability', pt.controller, [pt.sourceId])
      return 'done'
    }
  }
  let targetMap: Record<string, TargetRef[]> = {}
  if (reqs.length) {
    let flat = chosen?.targets
    if (!flat) {
      const forced = forcedTargets(reqs)
      if (forced) flat = forced
      else if (human && reqs.some((r) => r.req.legal.length > 0)) {
        const id = nextId(s, 'd')
        internal(s).pendingPlay = { kind: 'trigger' as PendingPlay['kind'], playerId: pt.controller, cardId: pt.sourceId, modes, waitingFor: 'targets', trigger: pt } as PendingPlay
        s.pending = { kind: 'chooseTargets', id, playerId: pt.controller, prompt: `${cardName(s, pt.sourceId)}: ${desc}`.slice(0, 160), requirements: reqs.map((r) => ({ ...r.req, min: Math.min(r.req.min, r.req.legal.length) })), sourceCardId: pt.sourceId }
        return 'wait'
      } else flat = aiChooseTargets(s, pt.controller, pt.sourceId, reqs)
    }
    let m = mapTargets(reqs, flat)
    if (!m.ok) m = mapTargets(reqs, aiChooseTargets(s, pt.controller, pt.sourceId, reqs))
    targetMap = m.map
  }
  const flat = Object.values(targetMap).flat()
  const item: StackItem = {
    id: nextId(s, 'st'),
    kind: 'trigger',
    sourceId: pt.sourceId,
    controller: pt.controller,
    abilityIndex: pt.triggerIndex,
    targets: flat,
    modes,
    description: desc,
    ctx: {
      key,
      targetMap,
      face: pt.face,
      event: pt.event as unknown as Record<string, unknown>,
      remembered: pt.remembered,
      optional: !!t?.OptionalDecider || undefined,
    },
  }
  s.stack.push(item)
  fireTargeted(s, item)
  log(s, `Ausgelöst: ${cardName(s, pt.sourceId)}${desc && desc !== cardName(s, pt.sourceId) ? ` – ${desc}` : ''}${flat.length ? ` → ${flat.map((x) => describeTarget(s, x)).join(', ')}` : ''}`, 'ability', pt.controller, [pt.sourceId])
  return 'done'
}

function chainTargetCount(script: ParsedScript | null, key: string, modes?: number[]): number {
  let n = 0
  const seen = new Set<string>()
  const visit = (k: string) => {
    if (seen.has(k)) return
    seen.add(k)
    const ab = abilityByKey(script, k)
    if (!ab) return
    if (ab.params.ValidTgts || (ab.params.TargetType && /Spell/.test(ab.params.TargetType))) n++
    if (ab.api === 'Charm') {
      const choices = (ab.params.Choices ?? '').split(',').map((x) => x.trim())
      for (const i of modes ?? []) if (choices[i]) visit(`S:${choices[i]}`)
    }
    if (ab.params.SubAbility) visit(`S:${ab.params.SubAbility}`)
  }
  visit(key)
  return n
}

/** Put all pending triggers on the stack (APNAP). Returns true if anything happened. */
export function flushTriggers(s: GameState): boolean {
  const ii = internal(s)
  if (!ii.pendingTriggers.length || s.pending) return false
  const order = apnap(s)
  const rank = (pid: PlayerId) => {
    const i = order.indexOf(pid)
    return i < 0 ? 99 : i
  }
  const list = ii.pendingTriggers.splice(0).filter((pt) => !s.players.find((p) => p.id === pt.controller)?.eliminated)
  list.sort((a, b) => rank(a.controller) - rank(b.controller))
  for (let i = 0; i < list.length; i++) {
    const r = putTriggerOnStack(s, list[i])
    if (r === 'wait') {
      ii.pendingTriggers.unshift(...list.slice(i + 1))
      return true
    }
  }
  s.priorityPlayerId = s.activePlayerId
  s.passed = []
  return true
}

/** Continue a cast/activation/trigger after the player answered a decision. */
export function continuePendingPlay(s: GameState, pid: PlayerId, answer: import('./types').DecisionAnswer): PlayResult {
  const ii = internal(s)
  const pp = ii.pendingPlay as (PendingPlay & { trigger?: PendingTrigger; costCards?: CardId[] }) | undefined
  if (!pp) return { error: 'Keine offene Entscheidung.' }
  const pending = s.pending
  s.pending = null
  ii.pendingPlay = undefined
  const cancel = (): PlayResult => {
    log(s, `${playerName(s, pid)} bricht ${cardName(s, pp.cardId)} ab.`, 'info', pid)
    return {}
  }
  if ((pp.kind as string) === 'trigger') {
    const pt = pp.trigger!
    let targets: TargetRef[] | undefined
    let modes = pp.modes
    if (pp.waitingFor === 'modes') modes = answer.kind === 'modes' ? answer.indices : undefined
    if (pp.waitingFor === 'targets') targets = answer.kind === 'targets' ? answer.targets : []
    const r = putTriggerOnStack(s, pt, { targets, modes })
    if (r === 'done') {
      flushTriggers(s)
    }
    return {}
  }
  const opts: PlayOpts = { targets: pp.targets, modes: pp.modes, xValue: pp.xValue, alternative: pp.alternative, face: pp.face, costCards: pp.costCards }
  switch (pp.waitingFor as string) {
    case 'modes':
      if (answer.kind !== 'modes' || !answer.indices.length) return cancel()
      opts.modes = answer.indices
      break
    case 'x':
      if (answer.kind !== 'number') return cancel()
      opts.xValue = answer.value
      break
    case 'targets': {
      if (answer.kind !== 'targets') return cancel()
      const reqs = pending && pending.kind === 'chooseTargets' ? pending.requirements : []
      const minTotal = reqs.reduce((t, r) => t + Math.min(r.min, r.legal.length), 0)
      if (answer.targets.length < minTotal || (!answer.targets.length && minTotal > 0)) return cancel()
      opts.targets = answer.targets
      break
    }
    case 'cost':
      if (answer.kind !== 'cards' || !answer.cardIds.length) return cancel()
      opts.costCards = answer.cardIds
      break
  }
  const r = pp.kind === 'cast' ? castSpell(s, pid, pp.cardId, opts) : activateAbility(s, pid, pp.cardId, pp.abilityIndex ?? 0, opts)
  if (r.error) {
    log(s, r.error, 'warn', pid)
    return r
  }
  return r
}

// ------------------------------------------------------------------ resolution

function itemScript(s: GameState, item: StackItem): ParsedScript | null {
  const face = ((item.ctx ?? {}) as { face?: 0 | 1 }).face ?? 0
  return scriptOf(defOf(s, item.sourceId), face)
}

/** Resolve the top object of the stack. */
export function resolveTop(s: GameState): void {
  const item = s.stack.pop()
  if (!item) return
  internal(s).windowActions = 0
  s.passed = []
  s.priorityPlayerId = null
  const ctx = (item.ctx ?? {}) as { targetMap?: Record<string, TargetRef[]>; aura?: boolean; permanent?: boolean }
  // fizzle check: all targets illegal
  const map = ctx.targetMap ?? {}
  const keys = Object.keys(map).filter((k) => map[k]?.length)
  if (keys.length) {
    const script = itemScript(s, item)
    let any = false
    for (const k of keys) {
      const ab = k === 'AURA' ? { kind: 'SP' as const, api: 'Attach', params: { ValidTgts: auraFilter(s, item, script) }, raw: '' } : abilityByKey(script, k)
      if (!ab) continue
      if (map[k].some((t) => stillLegal(s, t, ab, item.controller, item.sourceId))) any = true
    }
    if (!any) {
      log(s, `${cardName(s, item.sourceId)} wird wirkungslos (keine gültigen Ziele mehr).`, 'cast', item.controller, [item.sourceId])
      if (item.kind === 'spell' && !(ctx as { copy?: boolean }).copy) {
        const c = s.cards[item.sourceId]
        if (c && c.zone === 'stack') moveCard(s, c.id, c.exileOnLeave ? 'exile' : 'graveyard', { cause: 'resolve' })
      }
      emitUi(s, { kind: 'counter', stackId: item.id })
      return
    }
  }
  if (item.kind === 'spell' && ctx.permanent) {
    resolvePermanentSpell(s, item)
    return
  }
  const c = s.cards[item.sourceId]
  if (item.kind === 'spell' && !((item.ctx ?? {}) as { key?: string }).key) {
    warnUnsupported(s, 'spell:noScript', `${cardName(s, item.sourceId)}: Effekt nicht automatisiert – bitte manuell ausführen.`)
    if (c && c.zone === 'stack') moveCard(s, c.id, c.exileOnLeave ? 'exile' : 'graveyard', { cause: 'resolve' })
    return
  }
  startResolution(s, item)
}

function auraFilter(s: GameState, item: StackItem, script: ParsedScript | null): string {
  const sp = spellAbility(script)
  if (sp?.ability.api === 'Attach' && sp.ability.params.ValidTgts) return sp.ability.params.ValidTgts
  return auraRequirement(s, script, item.controller, item.sourceId)?.filter ?? 'Creature'
}

export { sameRef }
