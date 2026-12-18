/**
 * Does something on the table concern this player? "Pass until …" stops when it does: an attack on
 * them, an opponent's spell or ability aimed at them or their cards, or a mass effect (board wipe,
 * "each opponent …") that would reach them.
 */
import type { GameState, PlayerId, TargetRef } from './types'

/** Words of an effect that hits many things at once and would harm what it hits. */
const MASS = /\b(all|each)\b[^.;]{0,80}\b(creatures?|permanents?|artifacts?|enchantments?|planeswalkers?|lands?|nonland|tokens?)\b|\beach (player|opponent)\b|\b(all|each) other\b/i
const HARM = /\b(destroy|exile|damage|sacrifice|return|discard|lose|loses|mill|tap|gets? -|-\d|counter)/i

function nameOf(s: GameState, id: string): string {
  const c = s.cards[id]
  const d = c ? c.tokenDef ?? s.defs[c.defKey] : undefined
  return d ? (c?.transformed && d.back ? d.back.name : d.name) : 'Eine Karte'
}

function textOf(s: GameState, id: string): string {
  const c = s.cards[id]
  const d = c ? c.tokenDef ?? s.defs[c.defKey] : undefined
  if (!d) return ''
  return c?.transformed && d.back ? d.back.oracleText : d.oracleText
}

function hits(s: GameState, me: PlayerId, t: TargetRef): boolean {
  if (t.kind === 'player') return t.id === me
  if (t.kind === 'card') return s.cards[t.id]?.controller === me
  return false
}

/** Why the player should look now, or null when nothing concerns them. */
export function threatTo(s: GameState, me: PlayerId): string | null {
  const attackers = (s.combat?.attackers ?? []).filter((a) => s.cards[a.cardId]?.controller !== me && hits(s, me, a.target))
  if (attackers.length) return attackers.length === 1 ? `${nameOf(s, attackers[0].cardId)} greift dich an.` : `${attackers.length} Kreaturen greifen dich an.`
  const mine = s.battlefield.some((id) => s.cards[id]?.controller === me)
  for (const it of [...s.stack].reverse()) {
    if (it.controller === me) continue
    const name = it.sourceId ? nameOf(s, it.sourceId) : 'Ein Effekt'
    if (it.targets.some((t) => hits(s, me, t))) return `${name} zielt auf dich oder deine Karten.`
    const text = `${it.description}\n${it.kind === 'spell' && it.sourceId ? textOf(s, it.sourceId) : ''}`
    const players = /\beach (player|opponent)\b/i.test(text)
    if (MASS.test(text) && HARM.test(text) && (mine || players)) return `${name} würde auch dich treffen.`
  }
  return null
}
