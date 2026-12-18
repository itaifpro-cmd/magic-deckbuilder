/**
 * applyAction dispatcher: player intents (priority actions, decisions, manual sandbox actions).
 */
import type { CardDef, GameAction, GameState } from './types'
import type { Color } from '@/lib/scryfall'
import { cardName, defOf, emitUi, internal, log, player, playerName } from './util'
import { addCounters, createTokens, drawCards, eliminate, moveCard, sacrifice, setTapped, shuffleLibrary, zoneLabel } from './core'
import { activateAbility, castSpell, playLand } from './play'
import { answerDecision, passPriority } from './turn'
import { tapSourceForMana } from './mana'
import { threatTo } from './threat'
import { defaultAttackTarget } from './combat'
import { copyTokenDef, tokenDefFromText, tokenScriptFor } from './tokens'

/** A human may run manual actions for AI players too (other humans act for themselves). */
function mayActFor(s: GameState, actorId: string, pid: string): boolean {
  if (pid === actorId) return true
  const isHuman = (id: string) => !!s.players.find((x) => x.id === id)?.isHuman
  return isHuman(actorId) && !isHuman(pid)
}

/** Manual (sandbox) actions: own objects, and as a human also the AI players' objects. */
function mayManipulate(s: GameState, actorId: string, card: { owner: string; controller: string }): boolean {
  return mayActFor(s, actorId, card.owner) || mayActFor(s, actorId, card.controller)
}

/** Player a manual action is aimed at (defaults to the actor). */
function targetPlayer(s: GameState, actorId: string, target?: string) {
  const t = s.players.find((x) => x.id === (target ?? actorId))
  if (!t || t.eliminated || !mayActFor(s, actorId, t.id)) return null
  return t
}

export function applyActionInner(s: GameState, a: GameAction): { error?: string } {
  if (s.finished && a.type !== 'setNote') return { error: 'Die Partie ist beendet.' }
  const p = s.players.find((x) => x.id === a.playerId)
  if (!p) return { error: 'Unbekannter Spieler.' }
  if (p.eliminated && a.type !== 'setNote') return { error: 'Du bist bereits ausgeschieden.' }
  const ii = internal(s)
  switch (a.type) {
    case 'answer':
      return answerDecision(s, a.playerId, a.decisionId, a.answer)
    case 'pass': {
      if (s.pending) return { error: 'Bitte zuerst die offene Entscheidung treffen.' }
      if (s.priorityPlayerId !== a.playerId) return { error: 'Du hast gerade keine Priorität.' }
      passPriority(s, a.playerId)
      return {}
    }
    case 'passUntil': {
      // what concerned the player already when they chose to pass does not stop it again
      s.passUntil = { playerId: a.playerId, until: a.until, turn: s.turn, step: s.step, ignore: threatTo(s, a.playerId) }
      if (!s.pending && s.priorityPlayerId === a.playerId) passPriority(s, a.playerId)
      return {}
    }
    case 'playLand':
      if (s.pending) return { error: 'Bitte zuerst die offene Entscheidung treffen.' }
      return playLand(s, a.playerId, a.cardId, a.face)
    case 'cast': {
      if (s.pending) return { error: 'Bitte zuerst die offene Entscheidung treffen.' }
      const r = castSpell(s, a.playerId, a.cardId, { targets: a.targets, xValue: a.xValue, modes: a.modes, alternative: a.alternative, face: a.face })
      return r.error ? { error: r.error } : {}
    }
    case 'activate': {
      if (s.pending) return { error: 'Bitte zuerst die offene Entscheidung treffen.' }
      const r = activateAbility(s, a.playerId, a.cardId, a.abilityIndex, { targets: a.targets, xValue: a.xValue })
      return r.error ? { error: r.error } : {}
    }
    case 'tapForMana': {
      const r = tapSourceForMana(s, a.playerId, a.cardId, a.color)
      if (!r.ok) return { error: r.error }
      if (r.sacrifice) sacrifice(s, a.cardId)
      return {}
    }
    case 'toggleAttacker': {
      if (s.pending?.kind !== 'declareAttackers' || s.pending.playerId !== a.playerId) return { error: 'Gerade werden keine Angreifer gewählt.' }
      if (!s.pending.candidates.includes(a.cardId)) return { error: `${cardName(s, a.cardId)} kann nicht angreifen.` }
      s.combat ??= { attackers: [], blockers: [], blocksDeclared: [] }
      const i = s.combat.attackers.findIndex((x) => x.cardId === a.cardId)
      if (i >= 0 && (!a.target || (s.combat.attackers[i].target.kind === a.target.kind && s.combat.attackers[i].target.id === a.target.id))) s.combat.attackers.splice(i, 1)
      else {
        const target = a.target ?? defaultAttackTarget(s, a.cardId)
        if (!target) return { error: 'Kein Angriffsziel.' }
        if (i >= 0) s.combat.attackers[i].target = target
        else s.combat.attackers.push({ cardId: a.cardId, target })
      }
      return {}
    }
    case 'toggleBlocker': {
      if (s.pending?.kind !== 'declareBlockers' || s.pending.playerId !== a.playerId) return { error: 'Gerade werden keine Blocker gewählt.' }
      if (!s.combat) return { error: 'Kein Kampf.' }
      const i = s.combat.blockers.findIndex((x) => x.blockerId === a.blockerId)
      if (i >= 0 && (!a.attackerId || s.combat.blockers[i].attackerId === a.attackerId)) s.combat.blockers.splice(i, 1)
      else if (a.attackerId) {
        if (i >= 0) s.combat.blockers[i].attackerId = a.attackerId
        else s.combat.blockers.push({ blockerId: a.blockerId, attackerId: a.attackerId })
      }
      return {}
    }
    // ---------------------------------------------------------------- manual actions
    case 'moveCard': {
      const c = s.cards[a.cardId]
      if (!c) return { error: 'Unbekannte Karte.' }
      if (!mayManipulate(s, a.playerId, c)) return { error: 'Nur eigene Karten können verschoben werden.' }
      if (a.to === 'stack') return { error: 'Karten können nicht direkt auf den Stapel gelegt werden.' }
      if (c.zone === 'stack') {
        s.stack = s.stack.filter((x) => !(x.kind === 'spell' && x.sourceId === a.cardId))
      }
      const from = c.zone
      if (from === a.to && a.to === 'battlefield') {
        if (a.toPlayer && a.toPlayer !== c.controller) {
          c.controller = a.toPlayer
          log(s, `${playerName(s, a.playerId)} gibt ${playerName(s, a.toPlayer)} die Kontrolle über ${cardName(s, a.cardId)}.`, 'info', a.playerId, [a.cardId])
        }
        if (a.tapped !== undefined) setTapped(s, a.cardId, a.tapped)
        return {}
      }
      const ctrl = a.toPlayer ?? (c.owner === a.playerId || c.controller === a.playerId ? a.playerId : c.owner)
      moveCard(s, a.cardId, a.to, { position: a.position, tapped: a.tapped, controller: a.to === 'battlefield' ? ctrl : undefined, cause: 'manual', noCommanderReplacement: true })
      if (from !== 'hand' || a.to !== 'battlefield' || !s.cards[a.cardId].isToken) log(s, `${playerName(s, a.playerId)}: ${cardName(s, a.cardId)} (${zoneLabel(from)} → ${zoneLabel(a.to)}) – manuell.`, 'zone', a.playerId, [a.cardId])
      return {}
    }
    case 'setTapped': {
      const c = s.cards[a.cardId]
      if (!c || c.zone !== 'battlefield') return { error: 'Die Karte ist nicht auf dem Schlachtfeld.' }
      if (!mayManipulate(s, a.playerId, { owner: c.controller, controller: c.controller })) return { error: 'Nur eigene bleibende Karten.' }
      setTapped(s, a.cardId, a.tapped)
      return {}
    }
    case 'adjustLife': {
      const t = s.players.find((x) => x.id === a.target)
      if (!t || t.eliminated) return { error: 'Unbekannter Spieler.' }
      t.life += a.delta
      emitUi(s, { kind: 'life', playerId: t.id, delta: a.delta })
      log(s, `${t.name}: ${a.delta > 0 ? '+' : ''}${a.delta} Leben (manuell, jetzt ${t.life}).`, 'life', a.playerId)
      return {}
    }
    case 'adjustCounter': {
      const key = a.counter
      if (a.cardId) {
        const c = s.cards[a.cardId]
        if (!c) return { error: 'Unbekannte Karte.' }
        addCounters(s, a.cardId, key, a.delta)
        log(s, `${cardName(s, a.cardId)}: ${a.delta > 0 ? '+' : ''}${a.delta} ${key} (manuell).`, 'info', a.playerId, [a.cardId])
      } else {
        const t = s.players.find((x) => x.id === (a.target ?? a.playerId))
        if (!t) return { error: 'Unbekannter Spieler.' }
        if (key === 'poison') t.poison = Math.max(0, t.poison + a.delta)
        else {
          t.counters[key] = Math.max(0, (t.counters[key] ?? 0) + a.delta)
          if (!t.counters[key]) delete t.counters[key]
        }
        log(s, `${t.name}: ${a.delta > 0 ? '+' : ''}${a.delta} ${key === 'poison' ? 'Gift' : key} (manuell).`, 'info', a.playerId)
      }
      return {}
    }
    case 'adjustCommanderDamage': {
      const t = s.players.find((x) => x.id === a.target)
      if (!t) return { error: 'Unbekannter Spieler.' }
      t.commanderDamage[a.commanderId] = Math.max(0, (t.commanderDamage[a.commanderId] ?? 0) + a.delta)
      log(s, `${t.name}: Kommandeurschaden von ${cardName(s, a.commanderId)} ${a.delta > 0 ? '+' : ''}${a.delta} (manuell).`, 'damage', a.playerId)
      return {}
    }
    case 'createToken': {
      const count = Math.max(1, Math.min(a.count ?? 1, 50))
      const typesStr = a.types ?? (a.power !== undefined ? 'Creature' : 'Artifact')
      const [left, right = ''] = typesStr.split(/\s+[—–-]\s+/)
      const types = left.split(/\s+/).filter(Boolean)
      const subtypes = right.split(/\s+/).filter(Boolean)
      const colors = (a.colors ?? []) as Color[]
      const key = `token:manual:${a.name}:${a.power ?? ''}/${a.toughness ?? ''}:${colors.join('')}:${typesStr}:${(a.keywords ?? []).join(',')}`
      // known tokens (Treasure, Clue, Food …) come from their Forge script, so they keep their abilities
      const script = a.script ?? tokenScriptFor(a.name)
      const scripted = script ? s.defs[`token:${script}`] ?? tokenDefFromText(script, null) : undefined
      const def: CardDef = scripted
        ? scripted.image.normal || !a.image
          ? scripted
          : { ...scripted, key: `${scripted.key}:img`, image: a.image }
        : s.defs[key] ?? {
        key,
        name: a.name,
        scryfallId: '',
        manaCost: '',
        cmc: 0,
        typeLine: `Token ${types.join(' ')}${subtypes.length ? ` — ${subtypes.join(' ')}` : ''}`,
        supertypes: types.filter((t) => t === 'Legendary'),
        types: types.filter((t) => t !== 'Legendary'),
        subtypes,
        oracleText: (a.keywords ?? []).join(', '),
        power: a.power !== undefined ? String(a.power) : undefined,
        toughness: a.toughness !== undefined ? String(a.toughness) : undefined,
        colors,
        colorIdentity: colors,
        keywords: a.keywords ?? [],
        image: a.image ?? { small: '', normal: '', artCrop: '' },
        layout: 'token',
        set: '',
        rarity: 'common',
        script: {
          name: a.name,
          types: typesStr,
          pt: a.power !== undefined ? `${a.power}/${a.toughness ?? a.power}` : undefined,
          keywords: a.keywords ?? [],
          abilities: [],
          triggers: [],
          statics: [],
          replacements: [],
          svars: {},
        },
        isToken: true,
      }
      const owner = targetPlayer(s, a.playerId, a.controller)
      if (!owner) return { error: 'Unbekannter Spieler.' }
      const ids = createTokens(s, owner.id, def, count, { noReplacement: true })
      log(s, `${owner.name} erschafft ${ids.length}× ${a.name} (manuell).`, 'zone', owner.id, ids.slice(0, 5))
      return {}
    }
    case 'duplicate': {
      const c = s.cards[a.cardId]
      if (!c) return { error: 'Unbekannte Karte.' }
      if (!mayManipulate(s, a.playerId, c)) return { error: 'Nur eigene Karten.' }
      const base = defOf(s, a.cardId)
      const def = base.key.startsWith('copy:') ? base : copyTokenDef(base)
      const ctrl = c.zone === 'battlefield' ? c.controller : c.owner
      const ids = createTokens(s, ctrl, def, Math.max(1, Math.min(a.count ?? 1, 20)), { noReplacement: true })
      if (c.transformed) for (const id of ids) s.cards[id].transformed = true
      log(s, `${playerName(s, ctrl)} erhält ${ids.length > 1 ? `${ids.length} Kopien` : 'eine Kopie'} von ${cardName(s, a.cardId)} (manuell).`, 'zone', ctrl, ids.slice(0, 5))
      return {}
    }
    case 'draw': {
      const t = targetPlayer(s, a.playerId, a.target)
      if (!t) return { error: 'Unbekannter Spieler.' }
      const n = drawCards(s, t.id, Math.max(1, Math.min(a.count, 20)))
      log(s, `${t.name} zieht ${n} Karte${n === 1 ? '' : 'n'} (manuell).`, 'info', t.id)
      return {}
    }
    case 'shuffle': {
      const t = targetPlayer(s, a.playerId, a.target)
      if (!t) return { error: 'Unbekannter Spieler.' }
      shuffleLibrary(s, t.id)
      log(s, `${t.name} mischt die Bibliothek.`, 'info', t.id)
      return {}
    }
    case 'transform': {
      const c = s.cards[a.cardId]
      if (!c) return { error: 'Unbekannte Karte.' }
      if (!mayManipulate(s, a.playerId, c)) return { error: 'Nur eigene Karten.' }
      if (!defOf(s, a.cardId).back) return { error: 'Diese Karte hat keine Rückseite.' }
      c.transformed = !c.transformed
      log(s, `${cardName(s, a.cardId)} wird umgedreht.`, 'info', a.playerId, [a.cardId])
      return {}
    }
    case 'setNote': {
      const c = s.cards[a.cardId]
      if (!c) return { error: 'Unbekannte Karte.' }
      c.note = a.note || undefined
      return {}
    }
    case 'untapAll': {
      const t = targetPlayer(s, a.playerId, a.target)
      if (!t) return { error: 'Unbekannter Spieler.' }
      for (const id of s.battlefield) if (s.cards[id].controller === t.id) setTapped(s, id, false)
      log(s, `${t.name} enttappt alles (manuell).`, 'info', t.id)
      return {}
    }
    case 'concede':
      if (s.pending?.playerId === a.playerId) s.pending = null
      if (ii.pendingPlay?.playerId === a.playerId) ii.pendingPlay = undefined
      eliminate(s, a.playerId, 'aufgegeben')
      return {}
  }
  void player
  return { error: 'Unbekannte Aktion.' }
}
