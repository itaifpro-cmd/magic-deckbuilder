/**
 * Centre-screen "event spotlight": turns engine transitions (prev → next state + GameEvents)
 * into a queue of announcements – spell cast, resolution with outcome, attacks, blocks,
 * combat damage, triggers, lands, eliminations. Rendered by board/Spotlight.tsx.
 */
import { create } from 'zustand'
import type { CardId, GameEvent, GameState, PlayerId, StackItem, TargetRef } from '@/engine/types'
import { cardImageOf, cardName, commanderTaxOf, defOf, isCopyItem, isManualNote, stripCopyPrefix, viewOf } from './engineSafe'

export type SpotKind = 'cast' | 'resolve' | 'ability' | 'trigger' | 'counter' | 'attack' | 'block' | 'combat' | 'land' | 'eliminated' | 'manual'

export interface SpotCard {
  id: CardId
  name: string
  image?: string
  power?: number
}

export interface Spotlight {
  id: number
  kind: SpotKind
  /** acting player (colour, fly-in origin) */
  playerId?: PlayerId
  color?: string
  /** small label above the title, e.g. "Löst auf" */
  label?: string
  title: string
  /** effect / ability text */
  text?: string
  cards: SpotCard[]
  /** "→ X, Y" */
  targets?: string[]
  /** outcomes ("3 Schaden an Kael", "zieht 2 Karten" …) */
  lines?: string[]
  badge?: string
  /** base display time in ms (scaled by speed + mode) */
  duration: number
  /** small, non-blocking chip (lands) */
  subtle?: boolean
  mine?: boolean
}

interface SpotState {
  queue: Spotlight[]
  current: Spotlight | null
  push: (items: Spotlight[]) => void
  next: () => void
  clear: () => void
}

export const useSpotlight = create<SpotState>((set) => ({
  queue: [],
  current: null,
  push: (items) =>
    set((s) => {
      if (!items.length) return s
      let queue = [...s.queue, ...items]
      // never lag far behind the game: drop subtle ones first, then the oldest
      if (queue.length > 4) queue = queue.filter((q) => !q.subtle)
      if (queue.length > 6) queue = queue.slice(-6)
      return { queue }
    }),
  next: () => set((s) => ({ current: s.queue[0] ?? null, queue: s.queue.slice(1) })),
  clear: () => set({ queue: [], current: null }),
}))

// dev-only handle for visual tests
if (import.meta.env.DEV && typeof window !== 'undefined') (window as unknown as { __mfSpot?: unknown }).__mfSpot = useSpotlight

// ------------------------------------------------------------------ derivation

let seq = 0

const who = (s: GameState, pid: PlayerId | undefined) => {
  const p = s.players.find((x) => x.id === pid)
  return { name: p ? (p.isHuman ? 'Du' : p.name) : '?', human: !!p?.isHuman, color: p?.color }
}
/** German verb agreement for "Du" vs. third person. */
const v = (human: boolean, du: string, er: string) => (human ? du : er)

function card(s: GameState, id: CardId): SpotCard {
  const view = viewOf(s, id)
  return { id, name: cardName(s, id), image: cardImageOf(s, id, 'normal'), power: view?.power ?? undefined }
}

function targetLabel(s: GameState, t: TargetRef, stack: Map<string, StackItem>): string {
  if (t.kind === 'player') {
    const p = s.players.find((x) => x.id === t.id)
    return p ? (p.isHuman ? 'dich' : p.name) : '?'
  }
  if (t.kind === 'card') return cardName(s, t.id)
  const it = stack.get(t.id)
  return it ? cardName(s, it.sourceId) : 'einen Zauberspruch'
}

function isPermanentDef(s: GameState, id: CardId) {
  const d = defOf(s, id)
  if (!d) return false
  return d.types.some((t) => ['Creature', 'Artifact', 'Enchantment', 'Planeswalker', 'Land', 'Battle'].includes(t))
}

function isLand(s: GameState, id: CardId) {
  return !!defOf(s, id)?.types.includes('Land')
}

/** Remove "Ausgelöst: X – " style prefixes from log texts. */
function cleanText(t: string, name: string) {
  return t
    .replace(/^(Ausgelöst|Trigger|Fähigkeit|Aktiviert)\s*:\s*/i, '')
    .replace(new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*[–:-]\\s*`), '')
    .trim()
}

function outcomeLines(s: GameState, evs: GameEvent[], stack: Map<string, StackItem>, meId: PlayerId | undefined): string[] {
  const lines: string[] = []
  const damaged = new Map<string, number>()
  const tokens = new Map<string, number>()
  for (const e of evs) {
    switch (e.kind) {
      case 'damage': {
        lines.push(`${e.amount} Schaden an ${targetLabel(s, e.target, stack)}`)
        if (e.target.kind === 'player') damaged.set(e.target.id, (damaged.get(e.target.id) ?? 0) + e.amount)
        break
      }
      case 'life': {
        const w = who(s, e.playerId)
        if (e.delta > 0) lines.push(`${w.name} ${v(w.human, 'erhältst', 'erhält')} ${e.delta} Leben`)
        else if ((damaged.get(e.playerId) ?? 0) < -e.delta) lines.push(`${w.name} ${v(w.human, 'verlierst', 'verliert')} ${-e.delta} Leben`)
        break
      }
      case 'draw': {
        const w = who(s, e.playerId)
        lines.push(`${w.name} ${v(w.human, 'ziehst', 'zieht')} ${e.count === 1 ? 'eine Karte' : `${e.count} Karten`}`)
        break
      }
      case 'token': {
        const n = cardName(s, e.cardId)
        tokens.set(n, (tokens.get(n) ?? 0) + 1)
        break
      }
      case 'zone': {
        const n = cardName(s, e.cardId)
        const c = s.cards[e.cardId]
        if (c?.isToken && e.from === 'battlefield' && e.to !== 'battlefield') {
          lines.push(`${n} verschwindet`)
          break
        }
        if (e.from === 'battlefield' && e.to === 'graveyard') lines.push(`${n} ${defOf(s, e.cardId)?.types.includes('Creature') ? 'stirbt' : 'wird zerstört'}`)
        else if (e.from === 'battlefield' && e.to === 'exile') lines.push(`${n} wird ins Exil geschickt`)
        else if (e.from === 'battlefield' && e.to === 'hand') lines.push(`${n} kehrt auf die Hand zurück`)
        else if (e.from === 'battlefield' && e.to === 'library') lines.push(`${n} wird in die Bibliothek gemischt`)
        else if (e.to === 'battlefield' && e.from !== 'stack' && e.from !== 'hand') lines.push(`${n} kommt ins Spiel`)
        else if (e.from === 'graveyard' && e.to === 'hand') lines.push(`${n} kehrt aus dem Friedhof zurück`)
        else if (e.from === 'hand' && e.to === 'graveyard') lines.push(`${n} wird abgeworfen`)
        else if (e.from === 'library' && e.to === 'hand') {
          const owner = c ? who(s, c.owner) : null
          lines.push(c?.owner === meId ? `${n} auf deine Hand` : `${owner?.name ?? '?'} nimmt eine Karte auf die Hand`)
        } else if (e.from === 'library' && e.to === 'graveyard') lines.push(`${n} wird gemahlen`)
        break
      }
      default:
        break
    }
  }
  for (const [n, k] of tokens) lines.push(`${k > 1 ? `${k}× ` : ''}Spielstein: ${n}`)
  // de-duplicate identical lines ("2 Schaden an X" twice → "2× …")
  const counts = new Map<string, number>()
  for (const l of lines) counts.set(l, (counts.get(l) ?? 0) + 1)
  return [...counts].map(([l, k]) => (k > 1 ? `${k}× ${l}` : l)).slice(0, 6)
}

const BOUNDARY = new Set(['cast', 'resolve', 'counter', 'attack', 'block', 'turn', 'step', 'eliminated', 'gameOver'])

/**
 * Announcements for one engine transition. `stack` caches every stack item seen so far
 * (resolved items are gone from `next`).
 */
export function deriveSpotlights(prev: GameState, next: GameState, events: GameEvent[], stack: Map<string, StackItem>): Spotlight[] {
  for (const it of prev.stack) stack.set(it.id, it)
  for (const it of next.stack) stack.set(it.id, it)
  const meId = next.players.find((p) => p.isHuman)?.id
  const out: Spotlight[] = []
  const prevLogMax = prev.log.length ? prev.log[prev.log.length - 1].id : -1
  const newLog = next.log.filter((l) => l.id > prevLogMax)
  const castIds = new Set(events.filter((e) => e.kind === 'cast').map((e) => (e as { cardId: CardId }).cardId))
  const inCombatDamage = (st: string) => st === 'combatDamage' || st === 'firstStrikeDamage'
  const combatIds = new Set<CardId>([
    ...(prev.combat?.attackers.map((a) => a.cardId) ?? []),
    ...(prev.combat?.blockers.map((b) => b.blockerId) ?? []),
    ...(next.combat?.attackers.map((a) => a.cardId) ?? []),
    ...(next.combat?.blockers.map((b) => b.blockerId) ?? []),
  ])

  // group of events following index i until the next boundary event
  const groupAfter = (i: number) => {
    const g: GameEvent[] = []
    for (let k = i + 1; k < events.length; k++) {
      if (BOUNDARY.has(events[k].kind)) break
      g.push(events[k])
    }
    return g
  }

  for (let i = 0; i < events.length; i++) {
    const e = events[i]
    switch (e.kind) {
      case 'cast': {
        const w = who(next, e.playerId)
        const it = next.stack.find((x) => x.sourceId === e.cardId && x.kind === 'spell' && !isCopyItem(x)) ?? [...stack.values()].reverse().find((x) => x.sourceId === e.cardId && !isCopyItem(x))
        const c = next.cards[e.cardId]
        let badge: string | undefined
        if (c?.isCommander) {
          const paid = Math.max(0, commanderTaxOf(next, e.cardId) - 2)
          badge = paid > 0 ? `Commander · Steuer +${paid}` : 'Commander'
        }
        out.push({
          id: ++seq,
          kind: 'cast',
          playerId: e.playerId,
          color: w.color,
          title: `${w.name} ${v(w.human, 'wirkst', 'wirkt')} ${cardName(next, e.cardId)}`,
          cards: [card(next, e.cardId)],
          targets: it?.targets.length ? it.targets.map((t) => targetLabel(next, t, stack)) : undefined,
          badge,
          duration: 1250,
          mine: w.human,
        })
        break
      }
      case 'resolve': {
        const it = stack.get(e.stackId)
        const src = e.sourceId
        const kind = it?.kind ?? 'spell'
        const copy = isCopyItem(it)
        const lines = outcomeLines(next, groupAfter(i), stack, meId)
        if (kind === 'spell' && !copy && isPermanentDef(next, src) && !lines.length) break // the permanent simply appears
        const name = cardName(next, src)
        const log = [...newLog].reverse().find((l) => l.cardIds?.includes(src) && (l.kind === 'ability' || l.kind === 'cast'))
        const def = defOf(next, src)
        let text = (it?.description ? stripCopyPrefix(it.description) : '') || (log ? cleanText(log.text, name) : '') || (kind === 'spell' ? def?.oracleText : '') || ''
        if (text === name) text = kind === 'spell' ? def?.oracleText ?? '' : ''
        if (kind !== 'spell' && !text && !lines.length) break
        const w = who(next, it?.controller ?? next.cards[src]?.controller)
        out.push({
          id: ++seq,
          kind: kind === 'spell' ? 'resolve' : kind === 'trigger' ? 'trigger' : 'ability',
          playerId: it?.controller,
          color: w.color,
          label: copy ? 'Kopie löst auf' : kind === 'spell' ? 'Löst auf' : kind === 'trigger' ? 'Trigger' : 'Fähigkeit',
          title: copy ? `Kopie: ${name}` : name,
          text: text.length > 320 ? `${text.slice(0, 317)}…` : text,
          cards: [card(next, src)],
          targets: it?.targets.length ? it.targets.map((t) => targetLabel(next, t, stack)) : undefined,
          lines,
          duration: kind === 'spell' ? 1300 : 1100,
          mine: w.human,
        })
        break
      }
      case 'counter': {
        const it = stack.get(e.stackId)
        if (!it) break
        out.push({ id: ++seq, kind: 'counter', label: 'Neutralisiert', title: `${cardName(next, it.sourceId)} wird neutralisiert`, cards: [card(next, it.sourceId)], duration: 1100 })
        break
      }
      case 'attack': {
        // all consecutive attack events form one announcement
        const atk: { cardId: CardId; target: TargetRef }[] = []
        let k = i
        for (; k < events.length && events[k].kind === 'attack'; k++) {
          const a = events[k] as Extract<GameEvent, { kind: 'attack' }>
          atk.push({ cardId: a.attackerId, target: a.target })
        }
        i = k - 1
        const ctrl = next.cards[atk[0].cardId]?.controller
        const w = who(next, ctrl)
        const cards = atk.map((a) => card(next, a.cardId))
        const total = cards.reduce((n, c) => n + (c.power ?? 0), 0)
        const per = new Map<string, { label: string; n: number; power: number }>()
        atk.forEach((a, j) => {
          const key = `${a.target.kind}:${a.target.id}`
          const cur = per.get(key) ?? { label: targetLabel(next, a.target, stack), n: 0, power: 0 }
          cur.n++
          cur.power += cards[j].power ?? 0
          per.set(key, cur)
        })
        out.push({
          id: ++seq,
          kind: 'attack',
          playerId: ctrl,
          color: w.color,
          label: 'Angriff',
          title: `${w.name} ${v(w.human, 'greifst', 'greift')} an`,
          cards,
          lines: [...per.values()].map((p) => `→ ${p.label}: ${p.n} ${p.n === 1 ? 'Kreatur' : 'Kreaturen'} · Stärke ${p.power}`),
          badge: `Gesamtstärke ${total}`,
          duration: 1500,
          mine: w.human,
        })
        break
      }
      case 'block': {
        const bl: { blockerId: CardId; attackerId: CardId }[] = []
        let k = i
        for (; k < events.length && events[k].kind === 'block'; k++) bl.push(events[k] as Extract<GameEvent, { kind: 'block' }>)
        i = k - 1
        const ctrl = next.cards[bl[0].blockerId]?.controller
        const w = who(next, ctrl)
        out.push({
          id: ++seq,
          kind: 'block',
          playerId: ctrl,
          color: w.color,
          label: 'Blocker',
          title: `${w.name} ${v(w.human, 'blockst', 'blockt')}`,
          cards: bl.map((x) => card(next, x.blockerId)),
          lines: bl.map((x) => `${cardName(next, x.blockerId)} blockt ${cardName(next, x.attackerId)}`),
          duration: 1200,
          mine: w.human,
        })
        break
      }
      case 'damage': {
        // combat damage (not part of a resolving spell/ability): summarise the whole damage step
        if (!(inCombatDamage(prev.step) || inCombatDamage(next.step)) || (e.sourceId && !combatIds.has(e.sourceId))) break
        const g: GameEvent[] = [e]
        let k = i + 1
        for (; k < events.length && !BOUNDARY.has(events[k].kind); k++) g.push(events[k])
        i = k - 1
        const totals = new Map<string, { label: string; dmg: number }>()
        const deaths: string[] = []
        for (const x of g) {
          if (x.kind === 'damage') {
            const key = `${x.target.kind}:${x.target.id}`
            const cur = totals.get(key) ?? { label: x.target.kind === 'player' ? who(next, x.target.id).name : cardName(next, x.target.id), dmg: 0 }
            cur.dmg += x.amount
            totals.set(key, cur)
          }
          if (x.kind === 'zone' && x.from === 'battlefield' && x.to === 'graveyard') deaths.push(`${cardName(next, x.cardId)} stirbt`)
        }
        if (!totals.size) break
        out.push({
          id: ++seq,
          kind: 'combat',
          label: 'Kampfschaden',
          title: 'Kampfschaden',
          cards: [],
          lines: [...[...totals.values()].map((t) => `${t.label}: −${t.dmg}`), ...deaths].slice(0, 7),
          duration: 1200,
        })
        break
      }
      case 'zone': {
        if (e.from === 'hand' && e.to === 'battlefield' && isLand(next, e.cardId) && !castIds.has(e.cardId)) {
          const ctrl = next.cards[e.cardId]?.controller
          const w = who(next, ctrl)
          out.push({
            id: ++seq,
            kind: 'land',
            playerId: ctrl,
            color: w.color,
            title: `${w.name} ${v(w.human, 'spielst', 'spielt')} ${cardName(next, e.cardId)}`,
            cards: [card(next, e.cardId)],
            duration: 800,
            subtle: true,
            mine: w.human,
          })
        }
        break
      }
      case 'eliminated': {
        const w = who(next, e.playerId)
        out.push({
          id: ++seq,
          kind: 'eliminated',
          playerId: e.playerId,
          color: w.color,
          title: w.human ? 'Du bist ausgeschieden' : `${w.name} ist ausgeschieden`,
          text: e.reason,
          cards: [],
          duration: 1900,
        })
        break
      }
      default:
        break
    }
  }
  // copied spells: a new stack item with the same card id (no cast event)
  const before = new Set(prev.stack.map((x) => x.id))
  for (const it of next.stack) {
    if (before.has(it.id) || !isCopyItem(it)) continue
    const w = who(next, it.controller)
    out.push({
      id: ++seq,
      kind: 'cast',
      playerId: it.controller,
      color: w.color,
      label: 'Kopie',
      title: `${w.name} ${v(w.human, 'kopierst', 'kopiert')} ${cardName(next, it.sourceId)}`,
      cards: [card(next, it.sourceId)],
      targets: it.targets.length ? it.targets.map((t) => targetLabel(next, t, stack)) : undefined,
      badge: 'Kopie',
      duration: 1100,
      mine: w.human,
    })
  }
  // effects the engine couldn't automate – the player must act by hand
  for (const l of newLog) {
    if (!isManualNote(l)) continue
    out.push({
      id: ++seq,
      kind: 'manual',
      color: '#ffcf7a',
      label: 'Manuell',
      title: 'Bitte manuell ausführen',
      text: l.text,
      cards: l.cardIds?.[0] && next.cards[l.cardIds[0]] ? [card(next, l.cardIds[0])] : [],
      duration: 2600,
    })
  }
  // keep the cache small
  if (stack.size > 300) for (const k of [...stack.keys()].slice(0, stack.size - 200)) stack.delete(k)
  return out
}
