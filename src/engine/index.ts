/**
 * Public engine API. UI code imports only from here.
 * (Implementation lives in the sibling modules.)
 */
export * from './types'
import { produce, setAutoFreeze } from 'immer'
import type {
  ActionResult, CardDef, CardId, CardView, GameAction, GameSetup, GameState, PlayableMap, PlayerId, TargetRef,
} from './types'
import { applyActionInner } from './actions'
import { settle, unit } from './turn'
import { createGame as createGameImpl } from './create'
import { loadDefinitions as loadDefinitionsImpl } from './load'
import { getPlayable as getPlayableImpl } from './playable'
import { getCardView as getCardViewImpl } from './views'
import { attackTargets as attackTargetsImpl, blockOptions as blockOptionsImpl } from './combat'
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
  const s = createGameImpl(setup, defs)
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

function hasHumanTurn(s: GameState): boolean {
  return humanToAct(s) !== null
}

/**
 * Advance the game by one automatic unit (step transition, trigger, resolution or one AI decision)
 * when no human input is required. `delay` is a suggested pause (ms) before the next call so the
 * UI can animate. `changed === false` means the game waits for a human (see `state.pending` /
 * `state.priorityPlayerId`) or is finished.
 */
export function step(state: GameState): { state: GameState; changed: boolean; delay: number } {
  if (state.finished) return { state, changed: false, delay: 0 }
  let changed = false
  let delay = 0
  try {
    const next = produce(state, (d) => {
      d.events = []
      const t0 = Date.now()
      for (let i = 0; i < 60; i++) {
        if (hasHumanTurn(d)) break
        const u = unit(d)
        if (!u.changed) break
        changed = true
        if (u.delay > 0) {
          delay = u.delay
          break
        }
        if (d.finished) break
        if (Date.now() - t0 > 15) break
      }
      if (settle(d)) changed = true
      if (changed) d.updatedAt = Date.now()
    })
    if (!changed) return { state, changed: false, delay: 0 }
    return { state: next, changed: true, delay }
  } catch (e) {
    console.error('[engine] step failed', e)
    return recover(state)
  }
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
