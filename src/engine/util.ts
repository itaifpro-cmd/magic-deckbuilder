/**
 * Small shared helpers operating on (draft) game state.
 */
import type {
  CardDef, CardId, CardInstance, GameEvent, GameState, LogEntry, PlayerId, PlayerState, ZoneName,
} from './types'
import type { EngineInternal } from './internal'
import { isDraft, original } from 'immer'

// ------------------------------------------------------------------ RNG (mulberry32, state kept in GameState.rng)

export function rand(s: GameState): number {
  let t = (s.rng = (s.rng + 0x6d2b79f5) | 0)
  t = Math.imul(t ^ (t >>> 15), t | 1)
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

export function randInt(s: GameState, n: number): number {
  return Math.floor(rand(s) * n)
}

export function shuffleInPlace<T>(s: GameState, arr: T[]): void {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = randInt(s, i + 1)
    const t = arr[i]
    arr[i] = arr[j]
    arr[j] = t
  }
}

export function nextId(s: GameState, prefix: string): string {
  s.nextId += 1
  return `${prefix}${s.nextId}`
}

// ------------------------------------------------------------------ lookups

export function internal(s: GameState): EngineInternal {
  return s.internal as EngineInternal
}

export function player(s: GameState, id: PlayerId): PlayerState {
  const p = s.players.find((x) => x.id === id)
  if (!p) throw new Error(`unknown player ${id}`)
  return p
}

export function findPlayer(s: GameState, id: PlayerId | undefined | null): PlayerState | undefined {
  return id ? s.players.find((x) => x.id === id) : undefined
}

export function alivePlayers(s: GameState): PlayerState[] {
  return s.players.filter((p) => !p.eliminated)
}

export function opponents(s: GameState, id: PlayerId): PlayerState[] {
  return s.players.filter((p) => p.id !== id && !p.eliminated)
}

/** Next alive player after `id` in turn order. */
export function nextAlive(s: GameState, id: PlayerId): PlayerId {
  const idx = s.players.findIndex((p) => p.id === id)
  for (let i = 1; i <= s.players.length; i++) {
    const p = s.players[(idx + i) % s.players.length]
    if (!p.eliminated) return p.id
  }
  return id
}

/** Alive players in APNAP order starting with the active player. */
export function apnap(s: GameState): PlayerId[] {
  const idx = s.players.findIndex((p) => p.id === s.activePlayerId)
  const out: PlayerId[] = []
  for (let i = 0; i < s.players.length; i++) {
    const p = s.players[(idx + i) % s.players.length]
    if (!p.eliminated) out.push(p.id)
  }
  return out
}

export function card(s: GameState, id: CardId): CardInstance {
  const c = s.cards[id]
  if (!c) throw new Error(`unknown card ${id}`)
  return c
}

export function defOf(s: GameState, id: CardId): CardDef {
  const c = s.cards[id]
  // Definitions are never changed once added, so on drafts they are read from the frozen base state:
  // reading them through immer proxies is very slow and they are consulted constantly.
  const td = c.tokenDef
  if (td) return isDraft(td) ? (original(td) as CardDef) : td
  if (isDraft(s)) return (original(s) as GameState).defs[c.defKey] ?? s.defs[c.defKey]
  return s.defs[c.defKey]
}

export function cardName(s: GameState, id: CardId | undefined): string {
  if (!id || !s.cards[id]) return '?'
  const c = s.cards[id]
  const d = defOf(s, id)
  if (c.faceDown) return 'Verdeckte Karte'
  if (c.transformed && d.back) return d.back.name
  return d.name
}

export function playerName(s: GameState, id: PlayerId | undefined): string {
  return findPlayer(s, id)?.name ?? '?'
}

// ------------------------------------------------------------------ zones

export function zoneList(s: GameState, c: CardInstance, zone: ZoneName = c.zone): CardId[] | null {
  if (zone === 'battlefield') return s.battlefield
  if (zone === 'stack') return null
  const owner = player(s, c.owner)
  return owner[zone]
}

/** Remove a card id from whatever zone array it currently sits in (no events). */
export function detach(s: GameState, id: CardId): void {
  const c = s.cards[id]
  if (!c) return
  if (c.zone === 'stack') return
  const list = zoneList(s, c)
  if (!list) return
  const i = list.indexOf(id)
  if (i >= 0) list.splice(i, 1)
}

// ------------------------------------------------------------------ log & events

export function log(s: GameState, text: string, kind: LogEntry['kind'] = 'info', playerId?: PlayerId, cardIds?: CardId[]): void {
  const id = (s.log.length ? s.log[s.log.length - 1].id : 0) + 1
  s.log.push({ id, turn: s.turn, playerId, kind, text, cardIds })
  if (s.log.length > 400) s.log.splice(0, s.log.length - 400)
}

export function emitUi(s: GameState, e: GameEvent): void {
  s.events.push(e)
}

export function warnUnsupported(s: GameState, key: string, text?: string): void {
  const st = internal(s).unsupported
  st[key] = (st[key] ?? 0) + 1
  if (text) log(s, text, 'warn')
}

// ------------------------------------------------------------------ misc

export function clamp(n: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, n))
}

export function sum(arr: number[]): number {
  let t = 0
  for (const x of arr) t += x
  return t
}

export function uniq<T>(arr: T[]): T[] {
  return [...new Set(arr)]
}
