/**
 * Engine-only bookkeeping stored in GameState.internal (JSON).
 */
import type { CardId, DecisionAnswer, ManaColor, PlayerId, StackItem, TargetRef } from './types'

/** Internal trigger/event description used to match `T:` lines. */
export interface TriggerEvent {
  mode: string
  cardId?: CardId
  playerId?: PlayerId
  /** for ChangesZone */
  from?: string
  to?: string
  /** damage */
  sourceId?: CardId
  target?: TargetRef
  amount?: number
  combat?: boolean
  phase?: string
  /** attack target */
  defender?: TargetRef
  counter?: string
  /** spell cast: activating player */
  activator?: PlayerId
  /** BecomesTarget: the targeting object is a spell */
  spell?: boolean
  /** AttackersDeclared: all attackers with their attack targets */
  attackers?: { cardId: CardId; target: TargetRef }[]
  /** AttackerBlocked: the creatures blocking it */
  blockers?: CardId[]
  /** Drawn: how many cards this player has drawn this turn, including this one */
  drawNumber?: number
  /** SpellCast: how many spells the activator has cast this turn, including this one */
  castNumber?: number
  /** SpellCast: targets of the spell */
  targets?: TargetRef[]
  /** DamageBatch: all damage dealt simultaneously */
  hits?: { sourceId?: CardId; target: TargetRef; amount: number }[]
}

export interface PendingTrigger {
  sourceId: CardId
  controller: PlayerId
  /** index into the effective script's triggers */
  triggerIndex: number
  /** face of the source whose script holds the trigger */
  face: 0 | 1
  event: TriggerEvent
  /** Delayed trigger: explicit ability key to execute */
  execute?: string
  delayedId?: string
  remembered?: CardId[]
}

export interface DelayedTrigger {
  id: string
  sourceId: CardId
  controller: PlayerId
  face: 0 | 1
  mode: string
  phase?: string
  /** turn number from which on it may fire */
  fromTurn: number
  /** fire only in turns of this player (undefined = any) */
  validPlayer?: 'You' | 'Player' | 'Opponent'
  execute: string
  remembered: CardId[]
}

/** A human (or AI) cast/activation interrupted to ask for targets / modes / X. */
export interface PendingPlay {
  kind: 'cast' | 'activate' | 'trigger'
  playerId: PlayerId
  cardId: CardId
  abilityIndex?: number
  targets?: TargetRef[]
  modes?: number[]
  xValue?: number
  alternative?: string
  face?: 0 | 1
  /** cards chosen for additional costs */
  costCards?: CardId[]
  /** for kind 'trigger' */
  trigger?: PendingTrigger
  /** which decision we wait for */
  waitingFor: 'modes' | 'targets' | 'x' | 'cost'
}

/** Continuation of a resolving stack item (multi-step effects waiting for a decision). */
export interface Resolution {
  item: StackItem
  /** ability keys still to run (current first) */
  queue: string[]
  /** extra context */
  remembered: CardId[]
  /** player remembered by RepeatEach (Defined$ Remembered) */
  rememberedPlayer?: PlayerId
  /** answers for decisions raised while resolving, by decision id */
  answers: Record<string, DecisionAnswer>
  /** decision id currently waited for */
  waiting?: string
  /** per-ability scratch (phase counters etc.) – reset when moving to the next ability */
  scratch: Record<string, unknown>
  /** targets of the most recent ability with targets (for Defined$ Targeted) */
  lastTargets: TargetRef[]
  /** stack item was a spell that is still "on the stack" */
  isSpell: boolean
  /** chosen colour / type / number, if any */
  chosenColor?: ManaColor
  /** If the whole resolution was aborted (e.g. countered mid-way) */
  aborted?: boolean
}

export interface EngineInternal {
  phase: 'mulligan' | 'playing'
  /** players that still need to finish their mulligan (in order) */
  mulliganQueue: PlayerId[]
  pendingTriggers: PendingTrigger[]
  delayedTriggers: DelayedTrigger[]
  pendingPlay?: PendingPlay
  /** players who tried to draw from an empty library */
  drewFromEmpty: PlayerId[]
  /** cards that left the battlefield during the current unit (look-back triggers) */
  lkiLeft: CardId[]
  /** counts of unsupported features (stats + prioritisation) */
  unsupported: Record<string, number>
  /** step-entry bookkeeping */
  stepStarted: boolean
  /** remaining defending players who still have to declare blockers */
  blockQueue: PlayerId[]
  /** AI actions in the current priority window (loop guard) */
  windowActions: number
  /** per player spells cast this turn */
  spellsThisTurn: Record<PlayerId, number>
  /** per player cards drawn this turn */
  drawsThisTurn?: Record<PlayerId, number>
  /** temporary control changes to revert at cleanup */
  controlUntilEot: { cardId: CardId; owner: PlayerId }[]
  /** game start timestamp */
  startedAt: number
  /** counter for permanent timestamps */
  ts: number
  /** whether there was any first/double strike in this combat */
  firstStrikeCombat?: boolean
  /** players that already lost (for placements) in order */
  eliminationOrder: PlayerId[]
  /** total automatic units executed (diagnostics) */
  units: number
  /** turn on which each player last took a turn (for "nextTurn" modifiers) */
  lastTurnOf: Record<PlayerId, number>
  /** attackers that were blocked this combat (stay blocked even if the blockers die) */
  blockedAttackers?: CardId[]
  /** AI actions taken this turn per player (loop guard) */
  aiActionsThisTurn?: Record<PlayerId, number>
  /** turn the game was set up with (2-player first draw skip) */
  firstPlayer?: PlayerId
}

export function newInternal(): EngineInternal {
  return {
    phase: 'mulligan',
    mulliganQueue: [],
    pendingTriggers: [],
    delayedTriggers: [],
    drewFromEmpty: [],
    lkiLeft: [],
    unsupported: {},
    stepStarted: false,
    blockQueue: [],
    windowActions: 0,
    spellsThisTurn: {},
    controlUntilEot: [],
    startedAt: Date.now(),
    ts: 0,
    eliminationOrder: [],
    units: 0,
    lastTurnOf: {},
  }
}
