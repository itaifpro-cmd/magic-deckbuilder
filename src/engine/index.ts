/**
 * Public engine API. UI code imports only from here.
 * (Implementation lives in the sibling modules.)
 */
export * from './types'
import type {
  ActionResult, CardDef, CardId, CardView, GameAction, GameSetup, GameState, PlayableMap, PlayerId, TargetRef,
} from './types'

/** Fetch Scryfall data + Forge scripts for all names (cached in IndexedDB). */
export async function loadDefinitions(
  names: string[],
  onProgress?: (done: number, total: number, label: string) => void,
): Promise<{ defs: Record<string, CardDef>; missing: string[] }> {
  void names; void onProgress
  throw new Error('not implemented')
}

/** Build a fresh game: shuffled libraries, commanders in command zone, mulligan decisions pending. */
export function createGame(setup: GameSetup, defs: Record<string, CardDef>): GameState {
  void setup; void defs
  throw new Error('not implemented')
}

/** Apply a player intent. Returns the new state (input is never mutated) or an error. */
export function applyAction(state: GameState, action: GameAction): ActionResult {
  void action
  return { state, error: 'not implemented' }
}

/**
 * Advance the game by one automatic unit (step transition, trigger, resolution or one AI decision)
 * when no human input is required. `delay` is a suggested pause (ms) before the next call so the
 * UI can animate. `changed === false` means the game waits for a human (see `state.pending` /
 * `state.priorityPlayerId`) or is finished.
 */
export function step(state: GameState): { state: GameState; changed: boolean; delay: number } {
  return { state, changed: false, delay: 0 }
}

/** Everything the player can do right now with each card (for highlighting & drag/drop). */
export function getPlayable(state: GameState, playerId: PlayerId): PlayableMap {
  void state; void playerId
  return {}
}

/** Current characteristics of a card (P/T incl. counters/anthems, keywords, …). */
export function getCardView(state: GameState, cardId: CardId): CardView {
  void state; void cardId
  throw new Error('not implemented')
}

/** Definition for a card instance (tokens included). */
export function getDef(state: GameState, cardId: CardId): CardDef {
  const c = state.cards[cardId]
  return c.tokenDef ?? state.defs[c.defKey]
}

/** Legal attack targets for an attacker (opponents + their planeswalkers/battles). */
export function attackTargets(state: GameState, attackerId: CardId): TargetRef[] {
  void state; void attackerId
  return []
}

/** Attackers the given creature may block. */
export function blockOptions(state: GameState, blockerId: CardId): CardId[] {
  void state; void blockerId
  return []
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
  if (state.priorityPlayerId) {
    const p = state.players.find((x) => x.id === state.priorityPlayerId)
    return p?.isHuman ? p.id : null
  }
  return null
}
