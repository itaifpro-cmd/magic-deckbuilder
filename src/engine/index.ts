/**
 * Public engine API. UI code imports only from here.
 * (Implementation lives in the sibling modules.)
 */
export * from './types'
import { freeze, produce, setAutoFreeze } from 'immer'
import type {
  ActionResult, CardDef, CardId, CardView, GameAction, GameSetup, GameState, PlayableMap, PlayerId, TargetRef,
} from './types'
import { applyActionInner } from './actions'
import { settle, unit, type UnitResult } from './turn'
import { createGame as createGameImpl } from './create'
import { loadDefinitions as loadDefinitionsImpl } from './load'
import { getPlayable as getPlayableImpl } from './playable'
import { getCardView as getCardViewImpl } from './views'
import { attackTargets as attackTargetsImpl, blockOptions as blockOptionsImpl, previewCombatOn, type CombatPreview } from './combat'
import { internal, log } from './util'
import type { Resolution } from './internal'
import { moveCard } from './core'

setAutoFreeze(true)

/** Fetch Scryfall data + Forge scripts for all names (cached in IndexedDB). */
export async function loadDefinitions(
  names: string[],
  onProgress?: (done: number, total: number, label: string) => void,
): Promise<{ defs: Record<string, CardDef>; missing: string[] }> {
  return loadDefinitionsImpl(names, onProgress)
}

/** Build a fresh game: shuffled libraries, commanders in command zone, mulligan decisions pending. */
export function createGame(setup: GameSetup, defs: Record<string, CardDef>): GameState {
  const s = freeze(createGameImpl(setup, defs), true)
  // run the AI mulligans up to the first human decision so the UI can show it right away
  return produce(s, (d) => {
    for (let i = 0; i < 20; i++) {
      if (d.pending || internal(d).phase !== 'mulligan') break
      const r = unit(d)
      if (!r.changed) break
    }
  })
}

/** Apply a player intent. Returns the new state (input is never mutated) or an error. */
export function applyAction(state: GameState, action: GameAction): ActionResult {
  let error: string | undefined
  try {
    ensureFrozen(state)
    const next = produce(state, (d) => {
      d.events = []
      const r = applyActionInner(d, action)
      if (r.error) {
        error = r.error
        return
      }
      settle(d)
      d.updatedAt = Date.now()
    })
    if (error) return { state, error }
    return { state: next }
  } catch (e) {
    console.error('[engine] applyAction failed', action, e)
    return { state, error: 'Interner Regelfehler – bitte manuell weiterspielen.' }
  }
}

/**
 * Advance the game by one automatic unit (step transition, trigger, resolution or one AI decision)
 * when no human input is required. `delay` is a suggested pause (ms) before the next call so the
 * UI can animate. `changed === false` means the game waits for a human (see `state.pending` /
 * `state.priorityPlayerId`) or is finished.
 */
export function step(state: GameState): { state: GameState; changed: boolean; delay: number } {
  if (state.finished) return { state, changed: false, delay: 0 }
  ensureFrozen(state)
  let s = state
  let changed = false
  let delay = 0
  try {
    const t0 = Date.now()
    for (let i = 0; i < 200; i++) {
      let u: UnitResult = { changed: false, delay: 0 }
      const base = s
      const first = i === 0
      const next = produce(base, (d) => {
        if (first) d.events = []
        u = unit(d, base)
        if (u.changed) d.updatedAt = Date.now()
      })
      if (!u.changed) break
      s = next
      changed = true
      if (s.finished) break
      // a human holding priority may still auto-pass: never stop there (the UI waits for humans)
      const humanPrio = !s.pending && !!s.priorityPlayerId && !!s.players.find((p) => p.id === s.priorityPlayerId)?.isHuman
      if (u.delay > 0) {
        delay = Math.max(delay, u.delay)
        if (!humanPrio) break
      }
      if (Date.now() - t0 > 12 && !humanPrio) break
    }
    if (!changed) return { state, changed: false, delay: 0 }
    return { state: s, changed: true, delay }
  } catch (e) {
    console.error('[engine] step failed', e)
    return recover(changed ? s : state)
  }
}

/** Characteristics are cached for frozen states – make sure states loaded from storage are frozen. */
function ensureFrozen(s: GameState) {
  if (!Object.isFrozen(s) || !Object.isFrozen(s.cards)) freeze(s, true)
}

/** Last resort when a unit throws: drop whatever is stuck so the game can continue. */
function recover(state: GameState): { state: GameState; changed: boolean; delay: number } {
  try {
    const next = produce(state, (d) => {
      d.events = []
      const ii = internal(d)
      if (d.resolving) {
        const r = d.resolving as Resolution
        d.resolving = undefined
        const c = d.cards[r.item.sourceId]
        if (r.item.kind === 'spell' && c?.zone === 'stack') moveCard(d, c.id, 'graveyard', { cause: 'resolve', silent: true })
        d.pending = null
      } else if (d.pending) {
        d.pending = null
        ii.pendingPlay = undefined
      } else if (d.stack.length) {
        const item = d.stack.pop()!
        const c = d.cards[item.sourceId]
        if (item.kind === 'spell' && c?.zone === 'stack') moveCard(d, c.id, 'graveyard', { cause: 'resolve', silent: true })
      } else if (ii.pendingTriggers.length) {
        ii.pendingTriggers.shift()
      } else {
        ii.stepStarted = true
        d.priorityPlayerId = null
        d.passed = d.players.filter((p) => !p.eliminated).map((p) => p.id)
        d.priorityPlayerId = d.activePlayerId
      }
      log(d, 'Interner Regelfehler – ein Schritt wurde übersprungen. Bitte ggf. manuell korrigieren.', 'warn')
    })
    return { state: next, changed: true, delay: 0 }
  } catch {
    return { state, changed: false, delay: 0 }
  }
}

/** Everything the player can do right now with each card (for highlighting & drag/drop). */
export function getPlayable(state: GameState, playerId: PlayerId): PlayableMap {
  try {
    return getPlayableImpl(state, playerId)
  } catch (e) {
    console.warn('[engine] getPlayable failed', e)
    return {}
  }
}

/** Current characteristics of a card (P/T incl. counters/anthems, keywords, …). */
export function getCardView(state: GameState, cardId: CardId): CardView {
  return getCardViewImpl(state, cardId)
}

/** Definition for a card instance (tokens included). */
export function getDef(state: GameState, cardId: CardId): CardDef {
  const c = state.cards[cardId]
  return c.tokenDef ?? state.defs[c.defKey]
}

/** Legal attack targets for an attacker (opponents + their planeswalkers/battles). */
export function attackTargets(state: GameState, attackerId: CardId): TargetRef[] {
  try {
    return attackTargetsImpl(state, attackerId)
  } catch {
    return []
  }
}

/** Attackers the given creature may block. */
export function blockOptions(state: GameState, blockerId: CardId): CardId[] {
  try {
    return blockOptionsImpl(state, blockerId)
  } catch {
    return []
  }
}

export type { CombatPreview } from './combat'

/**
 * What the combat damage would do with these attackers and blockers: damage and deaths of creatures,
 * life totals afterwards. Ignores combat tricks and triggers. Null if nothing would happen or on errors.
 */
export function previewCombat(
  state: GameState,
  attackers: { cardId: CardId; target: TargetRef }[],
  blockers: { blockerId: CardId; attackerId: CardId }[],
  opts: { firstStrikeDone?: boolean } = {},
): CombatPreview | null {
  if (!attackers.length) return null
  let out: CombatPreview | null = null
  try {
    ensureFrozen(state)
    produce(state, (d) => {
      out = previewCombatOn(d, attackers, blockers, !!opts.firstStrikeDone)
      // throwaway draft: the result is discarded
    })
  } catch (e) {
    if (import.meta.env?.DEV) console.warn('[engine] previewCombat failed', e)
    return null
  }
  const r = out as CombatPreview | null
  if (!r || (!Object.keys(r.cards).length && !Object.keys(r.players).length)) return null
  return r
}

/** Current commander tax for a commander card. */
export function commanderTax(state: GameState, cardId: CardId): number {
  const c = state.cards[cardId]
  const p = state.players.find((x) => x.id === c?.owner)
  return 2 * (p?.commanderCasts[cardId] ?? 0)
}

/** True if a human must act now (pending decision or priority). */
export function humanToAct(state: GameState): PlayerId | null {
  if (state.finished) return null
  if (state.pending) {
    const p = state.players.find((x) => x.id === state.pending!.playerId)
    return p?.isHuman ? p.id : null
  }
  if (state.resolving) return null
  if (state.priorityPlayerId) {
    const p = state.players.find((x) => x.id === state.priorityPlayerId)
    return p?.isHuman && !p.eliminated ? p.id : null
  }
  return null
}
