/**
 * State-based actions (rule 704), Commander variant (40 life, 21 commander damage).
 */
import type { CardId, GameState } from './types'
import { cardName, internal, log, player } from './util'
import { characteristics } from './views'
import { eliminate, moveCard } from './core'

/** Run all state-based actions once. Returns true if anything happened. */
function sbaOnce(s: GameState): boolean {
  let changed = false
  const ii = internal(s)
  // players
  for (const p of s.players) {
    if (p.eliminated) continue
    if (p.life <= 0) {
      eliminate(s, p.id, 'keine Lebenspunkte mehr')
      changed = true
      continue
    }
    if (p.poison >= 10) {
      eliminate(s, p.id, '10 Giftmarken')
      changed = true
      continue
    }
    const lethal = Object.entries(p.commanderDamage).find(([, n]) => n >= s.rules.commanderDamageLimit)
    if (lethal) {
      eliminate(s, p.id, `${s.rules.commanderDamageLimit} Kommandeurschaden von ${cardName(s, lethal[0])}`)
      changed = true
      continue
    }
    if (ii.drewFromEmpty.includes(p.id)) {
      eliminate(s, p.id, 'musste von leerer Bibliothek ziehen')
      changed = true
    }
  }
  ii.drewFromEmpty = []
  if (s.finished) return changed

  // permanents
  const toGraveyard: { id: CardId; why: string }[] = []
  const legends = new Map<string, CardId[]>()
  for (const id of s.battlefield) {
    const c = s.cards[id]
    const ch = characteristics(s, id)
    // +1/+1 and -1/-1 annihilate
    const plus = c.counters['+1/+1'] ?? 0
    const minus = c.counters['-1/-1'] ?? 0
    if (plus > 0 && minus > 0) {
      const n = Math.min(plus, minus)
      c.counters['+1/+1'] = plus - n
      c.counters['-1/-1'] = minus - n
      if (!c.counters['+1/+1']) delete c.counters['+1/+1']
      if (!c.counters['-1/-1']) delete c.counters['-1/-1']
      changed = true
    }
    if (ch.types.includes('Creature')) {
      const t = ch.toughness ?? 0
      if (t <= 0) {
        toGraveyard.push({ id, why: 'Widerstandskraft 0' })
        continue
      }
      if (!ch.kw.has('indestructible') && (c.damage >= t || (c.damagedByDeathtouch && c.damage > 0))) {
        toGraveyard.push({ id, why: 'tödlicher Schaden' })
        continue
      }
    }
    if (ch.types.includes('Planeswalker') && (c.counters.loyalty ?? 0) <= 0) {
      toGraveyard.push({ id, why: 'keine Loyalität' })
      continue
    }
    if (ch.types.includes('Battle') && c.counters.defense !== undefined && c.counters.defense <= 0) {
      toGraveyard.push({ id, why: 'besiegt' })
      continue
    }
    if (ch.subtypes.includes('Aura')) {
      const host = c.attachedTo ? s.cards[c.attachedTo] : undefined
      if (!host || host.zone !== 'battlefield') {
        toGraveyard.push({ id, why: 'Aura ohne Ziel' })
        continue
      }
    }
    if (c.attachedTo && (ch.subtypes.includes('Equipment') || ch.subtypes.includes('Fortification'))) {
      const host = s.cards[c.attachedTo]
      if (!host || host.zone !== 'battlefield' || (ch.subtypes.includes('Equipment') && !characteristics(s, c.attachedTo).types.includes('Creature'))) {
        c.attachedTo = undefined
        changed = true
      }
    }
    if (ch.supertypes.includes('Legendary')) {
      const k = `${c.controller}|${ch.name}`
      legends.set(k, [...(legends.get(k) ?? []), id])
    }
  }
  for (const [, ids] of legends) {
    if (ids.length < 2) continue
    const sorted = [...ids].sort((a, b) => (s.cards[b].timestamp ?? 0) - (s.cards[a].timestamp ?? 0))
    for (const id of sorted.slice(1)) toGraveyard.push({ id, why: 'Legenden-Regel' })
  }
  for (const { id, why } of toGraveyard) {
    const c = s.cards[id]
    if (!c || c.zone !== 'battlefield') continue
    log(s, `${cardName(s, id)} wird auf den Friedhof gelegt (${why}).`, 'zone', c.controller, [id])
    moveCard(s, id, 'graveyard', { cause: 'sba' })
    changed = true
  }

  // tokens outside the battlefield cease to exist
  for (const p of s.players) {
    for (const zone of ['graveyard', 'exile', 'hand', 'library', 'command'] as const) {
      const list = p[zone]
      for (let i = list.length - 1; i >= 0; i--) {
        const c = s.cards[list[i]]
        if (c?.isToken) {
          list.splice(i, 1)
          c.zone = 'exile'
          changed = true
        }
      }
    }
  }
  return changed
}

/** Read-only check: would state-based actions change anything? (cheap on frozen states) */
export function sbaPending(s: GameState): boolean {
  const ii = internal(s)
  if (ii.drewFromEmpty.length) return true
  for (const p of s.players) {
    if (p.eliminated) continue
    if (p.life <= 0 || p.poison >= 10) return true
    for (const k in p.commanderDamage) if (p.commanderDamage[k] >= s.rules.commanderDamageLimit) return true
    for (const zone of ['graveyard', 'exile', 'hand', 'library', 'command'] as const) {
      if (zone === 'library') continue
      for (const id of p[zone]) if (s.cards[id]?.isToken) return true
    }
  }
  const legends = new Set<string>()
  for (const id of s.battlefield) {
    const c = s.cards[id]
    if ((c.counters['+1/+1'] ?? 0) > 0 && (c.counters['-1/-1'] ?? 0) > 0) return true
    const ch = characteristics(s, id)
    if (ch.types.includes('Creature')) {
      const t = ch.toughness ?? 0
      if (t <= 0) return true
      if (!ch.kw.has('indestructible') && (c.damage >= t || (c.damagedByDeathtouch && c.damage > 0))) return true
    }
    if (ch.types.includes('Planeswalker') && (c.counters.loyalty ?? 0) <= 0) return true
    if (ch.types.includes('Battle') && c.counters.defense !== undefined && c.counters.defense <= 0) return true
    if (ch.subtypes.includes('Aura')) {
      const host = c.attachedTo ? s.cards[c.attachedTo] : undefined
      if (!host || host.zone !== 'battlefield') return true
    }
    if (c.attachedTo && ch.subtypes.includes('Equipment')) {
      const host = s.cards[c.attachedTo]
      if (!host || host.zone !== 'battlefield' || !characteristics(s, c.attachedTo).types.includes('Creature')) return true
    }
    if (ch.supertypes.includes('Legendary')) {
      const k = `${c.controller}|${ch.name}`
      if (legends.has(k)) return true
      legends.add(k)
    }
  }
  return false
}

/** Repeat state-based actions until nothing changes. */
export function checkSBA(s: GameState): boolean {
  let any = false
  for (let i = 0; i < 20; i++) {
    if (!sbaOnce(s)) break
    any = true
    if (s.finished) break
  }
  internal(s).lkiLeft = []
  void player
  return any
}
