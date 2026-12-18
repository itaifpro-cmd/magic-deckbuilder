/**
 * Command Zone game engine – public data model.
 *
 * Design:
 *  - GameState is plain JSON (serialisable) so a running game can be saved to IndexedDB
 *    at any moment and resumed later, and later be synced over the network.
 *  - All changes go through `applyAction(state, action)` (user/AI intents) and
 *    `step(state)` (automatic progress: turn structure, triggers, AI turns).
 *  - Card rules come from Forge card scripts (github.com/Card-Forge/forge, GPL-3.0) fetched at
 *    runtime, with Scryfall oracle data as fallback. Anything not automated can always be done by
 *    hand (manual actions), so a game never gets stuck.
 */
import type { Color } from '@/lib/scryfall'

export type PlayerId = string
export type CardId = string

export type ZoneName = 'library' | 'hand' | 'battlefield' | 'graveyard' | 'exile' | 'command' | 'stack'

export type Step =
  | 'untap'
  | 'upkeep'
  | 'draw'
  | 'main1'
  | 'beginCombat'
  | 'declareAttackers'
  | 'declareBlockers'
  | 'firstStrikeDamage'
  | 'combatDamage'
  | 'endCombat'
  | 'main2'
  | 'end'
  | 'cleanup'

export const STEP_ORDER: Step[] = [
  'untap', 'upkeep', 'draw', 'main1', 'beginCombat', 'declareAttackers', 'declareBlockers',
  'firstStrikeDamage', 'combatDamage', 'endCombat', 'main2', 'end', 'cleanup',
]

export const STEP_LABEL: Record<Step, string> = {
  untap: 'Enttappen',
  upkeep: 'Versorgung',
  draw: 'Ziehen',
  main1: 'Hauptphase 1',
  beginCombat: 'Kampfbeginn',
  declareAttackers: 'Angreifer',
  declareBlockers: 'Blocker',
  firstStrikeDamage: 'Erstschlag',
  combatDamage: 'Kampfschaden',
  endCombat: 'Kampfende',
  main2: 'Hauptphase 2',
  end: 'Endphase',
  cleanup: 'Aufräumen',
}

export type ManaColor = 'W' | 'U' | 'B' | 'R' | 'G' | 'C'
export type ManaPool = Record<ManaColor, number>

// ------------------------------------------------------------------ Forge scripts

/** One `A:` / `SVar:...:DB$` line of a Forge card script, split into key/value params. */
export interface ForgeAbility {
  /** 'SP' = spell ability, 'AB' = activated ability, 'DB' = sub ability (SVar) */
  kind: 'SP' | 'AB' | 'DB'
  /** Forge API name, e.g. "DealDamage", "Draw", "ChangeZone", "Mana" */
  api: string
  params: Record<string, string>
  raw: string
}

export interface ParsedScript {
  name: string
  manaCost?: string
  types?: string
  pt?: string
  loyalty?: string
  keywords: string[]
  abilities: ForgeAbility[]
  /** `T:` lines as key/value params (Mode, Execute, ValidCard, …) */
  triggers: Record<string, string>[]
  /** `S:` lines */
  statics: Record<string, string>[]
  /** `R:` lines */
  replacements: Record<string, string>[]
  svars: Record<string, string>
  /** For double-faced / split / adventure cards: the other faces */
  faces?: ParsedScript[]
  oracle?: string
}

// ------------------------------------------------------------------ cards

export interface CardImages {
  small: string
  normal: string
  large?: string
  artCrop: string
}

/** The printing a deck card is played with (images of the player's chosen / favourite print). */
export interface CardPrint {
  /** Scryfall print id */
  id?: string
  image: CardImages
  back?: CardImages
}

export interface CardFaceDef {
  name: string
  manaCost: string
  typeLine: string
  oracleText: string
  power?: string
  toughness?: string
  loyalty?: string
  defense?: string
  colors: Color[]
  image?: CardImages
}

/** Immutable card definition (one per distinct card name). */
export interface CardDef {
  key: string
  name: string
  scryfallId: string
  oracleId?: string
  manaCost: string
  cmc: number
  typeLine: string
  supertypes: string[]
  types: string[]
  subtypes: string[]
  oracleText: string
  power?: string
  toughness?: string
  loyalty?: string
  defense?: string
  colors: Color[]
  colorIdentity: Color[]
  keywords: string[]
  producedMana?: string[]
  image: CardImages
  layout: string
  set: string
  rarity: string
  /** Back face (transform / modal DFC) */
  back?: CardFaceDef
  /** Parsed Forge script, `null` if none was found (oracle fallback is used). */
  script?: ParsedScript | null
  isToken?: boolean
}

export interface Modifier {
  id: string
  sourceId?: CardId
  power?: number
  toughness?: number
  setPower?: number
  setToughness?: number
  addKeywords?: string[]
  removeKeywords?: string[]
  addTypes?: string[]
  until: 'eot' | 'permanent' | 'nextTurn'
}

export interface CardInstance {
  id: CardId
  defKey: string
  owner: PlayerId
  controller: PlayerId
  zone: ZoneName
  tapped: boolean
  /** Entered the battlefield / changed control this turn (summoning sickness). */
  summoningSick: boolean
  damage: number
  damagedByDeathtouch?: boolean
  counters: Record<string, number>
  attachedTo?: CardId
  isCommander?: boolean
  isToken?: boolean
  /** Printing from the player's deck (chosen / favourite print) – shown instead of the definition's default image. */
  print?: CardPrint
  /** Tokens carry their own definition. */
  tokenDef?: CardDef
  transformed?: boolean
  faceDown?: boolean
  revealed?: boolean
  modifiers: Modifier[]
  /** Loyalty ability already used this turn */
  activatedThisTurn?: boolean
  /** Free text sticky note set by players */
  note?: string
  /** Order in which permanents entered (legend rule keeps the newest). */
  timestamp?: number
  /** Turn number the card entered its current zone. */
  enteredTurn?: number
  /** Adventurer card exiled "on an adventure" – may be cast from exile. */
  onAdventure?: boolean
  /** Face used when cast / played (MDFC, adventure, split). */
  castFace?: 0 | 1
  /** Exile instead of any other zone when it leaves the stack (flashback). */
  exileOnLeave?: boolean
  /** Activations per ability index this turn (activation limits / AI loop guard). */
  abilityUses?: Record<number, number>
  /** Creature type chosen for this permanent ("choose a creature type"). */
  chosenType?: string
  /** How this object was cast (kept from the stack onto the battlefield; cleared when it changes zones otherwise). */
  cast?: { by: PlayerId; from: ZoneName; kicked?: boolean }
}

/** Characteristics after applying counters, statics and modifiers. */
export interface CardView {
  id: CardId
  def: CardDef
  name: string
  power: number | null
  toughness: number | null
  basePower: number | null
  baseToughness: number | null
  loyalty: number | null
  keywords: string[]
  types: string[]
  subtypes: string[]
  isCreature: boolean
  isLand: boolean
  isPlaneswalker: boolean
  canAttack: boolean
  canBlock: boolean
  hasSummoningSickness: boolean
}

// ------------------------------------------------------------------ targets, stack, combat

export type TargetRef =
  | { kind: 'player'; id: PlayerId }
  | { kind: 'card'; id: CardId }
  | { kind: 'stack'; id: string }

export interface TargetRequirement {
  prompt: string
  min: number
  max: number
  legal: TargetRef[]
}

export interface StackItem {
  id: string
  kind: 'spell' | 'ability' | 'trigger'
  /** For spells the card itself; for abilities the source permanent. */
  sourceId: CardId
  controller: PlayerId
  /** Which ability of the source's script (index into abilities/triggers), if any. */
  abilityIndex?: number
  targets: TargetRef[]
  xValue?: number
  modes?: number[]
  description: string
  /** Engine internal data (trigger context, remembered objects …). Must stay JSON. */
  ctx?: Record<string, unknown>
}

export interface CombatState {
  attackers: { cardId: CardId; target: TargetRef }[]
  blockers: { blockerId: CardId; attackerId: CardId }[]
  /** players who already declared blockers this combat */
  blocksDeclared: PlayerId[]
  firstStrikeDone?: boolean
}

// ------------------------------------------------------------------ decisions

interface DecisionBase {
  id: string
  playerId: PlayerId
  prompt: string
  sourceCardId?: CardId
}

export type Decision =
  | (DecisionBase & { kind: 'mulligan'; mulligansTaken: number })
  | (DecisionBase & { kind: 'mulliganBottom'; count: number })
  | (DecisionBase & { kind: 'priority' })
  | (DecisionBase & { kind: 'declareAttackers'; candidates: CardId[] })
  | (DecisionBase & { kind: 'declareBlockers'; candidates: CardId[]; attackers: CardId[] })
  | (DecisionBase & { kind: 'chooseTargets'; requirements: TargetRequirement[] })
  | (DecisionBase & {
      kind: 'chooseCards'
      cardIds: CardId[]
      min: number
      max: number
      zone?: ZoneName
      reveal?: boolean
      /** what the choice is for – lets the UI phrase buttons and the AI pick well */
      purpose?: 'search' | 'discard' | 'sacrifice' | 'dig' | 'putBack' | 'exile' | 'return' | 'destroy' | 'other'
    })
  | (DecisionBase & { kind: 'chooseMode'; options: string[]; min: number; max: number })
  | (DecisionBase & { kind: 'chooseNumber'; min: number; max: number })
  | (DecisionBase & { kind: 'chooseColor'; options: ManaColor[] })
  | (DecisionBase & { kind: 'chooseOption'; options: string[] })
  | (DecisionBase & { kind: 'yesNo'; yesLabel?: string; noLabel?: string })
  | (DecisionBase & { kind: 'scry'; cardIds: CardId[] })
  | (DecisionBase & { kind: 'orderCards'; cardIds: CardId[] })
  /** order things that need not be cards (simultaneous triggers): answered with `modes`, the indices in the chosen order */
  | (DecisionBase & { kind: 'orderItems'; items: { label: string; cardId?: CardId }[]; firstLabel?: string; lastLabel?: string })
  | (DecisionBase & { kind: 'discard'; count: number })

export type DecisionKind = Decision['kind']

export type DecisionAnswer =
  | { kind: 'mulligan'; keep: boolean }
  | { kind: 'cards'; cardIds: CardId[] }
  | { kind: 'targets'; targets: TargetRef[] }
  | { kind: 'modes'; indices: number[] }
  | { kind: 'number'; value: number }
  | { kind: 'color'; color: ManaColor }
  | { kind: 'option'; index: number }
  | { kind: 'yesNo'; yes: boolean }
  | { kind: 'scry'; top: CardId[]; bottom: CardId[] }
  | { kind: 'attackers'; attackers: { cardId: CardId; target: TargetRef }[] }
  | { kind: 'blockers'; blocks: { blockerId: CardId; attackerId: CardId }[] }

// ------------------------------------------------------------------ actions

export type GameAction =
  // decisions & flow
  | { type: 'answer'; playerId: PlayerId; decisionId: string; answer: DecisionAnswer }
  | { type: 'pass'; playerId: PlayerId }
  /** Human convenience: pass until the next own main phase / until something happens. */
  | { type: 'passUntil'; playerId: PlayerId; until: 'endOfTurn' | 'myTurn' | 'nextStep' }
  // regular plays
  | { type: 'playLand'; playerId: PlayerId; cardId: CardId; face?: 0 | 1 }
  | { type: 'cast'; playerId: PlayerId; cardId: CardId; targets?: TargetRef[]; xValue?: number; modes?: number[]; alternative?: string; face?: 0 | 1 }
  | { type: 'activate'; playerId: PlayerId; cardId: CardId; abilityIndex: number; targets?: TargetRef[]; xValue?: number }
  | { type: 'tapForMana'; playerId: PlayerId; cardId: CardId; color?: ManaColor }
  /** Drag an attacker onto a player/planeswalker during the declare attackers decision. */
  | { type: 'toggleAttacker'; playerId: PlayerId; cardId: CardId; target?: TargetRef }
  | { type: 'toggleBlocker'; playerId: PlayerId; blockerId: CardId; attackerId?: CardId }
  // manual / sandbox actions – the human may use them on every object (opponents' included)
  | { type: 'moveCard'; playerId: PlayerId; cardId: CardId; to: ZoneName; toPlayer?: PlayerId; position?: 'top' | 'bottom' | 'random'; tapped?: boolean }
  | { type: 'setTapped'; playerId: PlayerId; cardId: CardId; tapped: boolean }
  | { type: 'adjustLife'; playerId: PlayerId; target: PlayerId; delta: number }
  | { type: 'adjustCounter'; playerId: PlayerId; cardId?: CardId; target?: PlayerId; counter: string; delta: number }
  | { type: 'adjustCommanderDamage'; playerId: PlayerId; target: PlayerId; commanderId: CardId; delta: number }
  | { type: 'createToken'; playerId: PlayerId; controller?: PlayerId; name: string; /** Forge token script (e.g. c_a_treasure_sac): the token gets that script's abilities */ script?: string; power?: number; toughness?: number; types?: string; colors?: Color[]; keywords?: string[]; count?: number; image?: CardImages }
  | { type: 'draw'; playerId: PlayerId; count: number; target?: PlayerId }
  | { type: 'shuffle'; playerId: PlayerId; target?: PlayerId }
  /** Token copy of a card (same rules text and abilities) for the card's controller. */
  | { type: 'duplicate'; playerId: PlayerId; cardId: CardId; count?: number }
  | { type: 'transform'; playerId: PlayerId; cardId: CardId }
  | { type: 'setNote'; playerId: PlayerId; cardId: CardId; note: string }
  | { type: 'untapAll'; playerId: PlayerId; target?: PlayerId }
  | { type: 'concede'; playerId: PlayerId }

export interface ActionResult {
  state: GameState
  /** German, user-facing error if the action was illegal (state unchanged then). */
  error?: string
}

// ------------------------------------------------------------------ log & events

export interface LogEntry {
  id: number
  turn: number
  playerId?: PlayerId
  kind: 'info' | 'turn' | 'cast' | 'ability' | 'combat' | 'damage' | 'life' | 'zone' | 'warn' | 'system'
  text: string
  cardIds?: CardId[]
}

/** Transient events produced by the last action/step – used by the UI for animations. */
export type GameEvent =
  | { kind: 'damage'; target: TargetRef; amount: number; sourceId?: CardId }
  | { kind: 'life'; playerId: PlayerId; delta: number }
  | { kind: 'zone'; cardId: CardId; from: ZoneName; to: ZoneName }
  | { kind: 'draw'; playerId: PlayerId; count: number }
  | { kind: 'cast'; playerId: PlayerId; cardId: CardId }
  | { kind: 'resolve'; stackId: string; sourceId: CardId }
  | { kind: 'counter'; stackId: string }
  | { kind: 'attack'; attackerId: CardId; target: TargetRef }
  | { kind: 'block'; blockerId: CardId; attackerId: CardId }
  | { kind: 'shuffle'; playerId: PlayerId }
  | { kind: 'token'; cardId: CardId }
  | { kind: 'eliminated'; playerId: PlayerId; reason: string }
  | { kind: 'turn'; playerId: PlayerId; turn: number }
  | { kind: 'step'; step: Step }
  | { kind: 'gameOver'; winnerId: PlayerId | null }

// ------------------------------------------------------------------ players & game

export type Personality = 'aggro' | 'control' | 'midrange' | 'chaos'
export type Difficulty = 'easy' | 'normal' | 'hard'

export interface AIProfile {
  personality: Personality
  difficulty: Difficulty
}

export interface PlayerState {
  id: PlayerId
  name: string
  isHuman: boolean
  ai?: AIProfile
  /** UI accent colour (hex) */
  color: string
  avatar?: string
  deckName?: string
  life: number
  poison: number
  /** damage taken per opposing commander card id */
  commanderDamage: Record<CardId, number>
  library: CardId[]
  hand: CardId[]
  graveyard: CardId[]
  exile: CardId[]
  command: CardId[]
  manaPool: ManaPool
  landsPlayedThisTurn: number
  maxLandsPerTurn: number
  commanderIds: CardId[]
  /** how often each commander was cast from the command zone (commander tax = 2 × casts) */
  commanderCasts: Record<CardId, number>
  counters: Record<string, number>
  mulligans: number
  hasKept: boolean
  eliminated: boolean
  eliminatedReason?: string
  /** Turn number the player was eliminated (for placements) */
  eliminatedTurn?: number
}

export interface GameRules {
  startingLife: number
  commanderDamageLimit: number
  freeFirstMulligan: boolean
  /** Commander goes back to the command zone automatically when it would die / be exiled. */
  autoCommanderReturn: boolean
  /** Human only gets priority when they can actually do something. */
  autoPass: boolean
  /** Steps in which the human always stops (in addition to own main phases). */
  humanStops: Step[]
  /** The human goes through every step by hand: nothing is passed for them (setting "Jede Phase selbst durchgehen"). */
  stepByStep?: boolean
}

export interface PlayerStats {
  damageDealt: number
  cardsDrawn: number
  spellsCast: number
  creaturesKilled: number
  lifeHistory: { turn: number; life: number }[]
}

export interface GameState {
  version: 1
  id: string
  title: string
  createdAt: number
  updatedAt: number
  rng: number
  players: PlayerState[]
  cards: Record<CardId, CardInstance>
  defs: Record<string, CardDef>
  battlefield: CardId[]
  stack: StackItem[]
  turn: number
  activePlayerId: PlayerId
  step: Step
  /** Player who currently holds priority (null while a decision is pending or nothing to do). */
  priorityPlayerId: PlayerId | null
  /** Players who passed priority in succession since the last action. */
  passed: PlayerId[]
  /** A human used passUntil – auto-pass until this condition. */
  passUntil?: { playerId: PlayerId; until: 'endOfTurn' | 'myTurn' | 'nextStep'; turn: number; step: Step; ignore?: string | null }
  combat: CombatState | null
  pending: Decision | null
  /** Engine-internal continuation for multi-step resolutions (JSON). */
  resolving?: unknown
  log: LogEntry[]
  events: GameEvent[]
  finished: boolean
  winnerId: PlayerId | null
  rules: GameRules
  nextId: number
  stats: Record<PlayerId, PlayerStats>
  /** Engine-internal bookkeeping (pending triggers, mulligan order, …). JSON, opaque to the UI. */
  internal?: unknown
  /** Set when the game runs on a remote rules engine (Forge) instead of this one. */
  remote?: RemoteInfo
}

/** A question of the remote engine that is answered by clicking things on the board plus OK / Cancel. */
export interface RemotePrompt {
  message: string
  ok: { label: string; enabled: boolean }
  cancel: { label: string; enabled: boolean; endsTurn?: boolean }
  /** the player holds priority (OK passes) */
  priority: boolean
  /** paying a cost: lands can be tapped by clicking them */
  paying: boolean
  /** clickable objects as TargetRef ids ('card:12', 'player:p1', 'stack:99') */
  selectable: string[]
  /** already chosen / currently highlighted objects (same id format) */
  highlighted: string[]
  /** card the prompt is about */
  cardId?: CardId
}

export interface RemoteInfo {
  engine: 'forge'
  prompt: RemotePrompt | null
  /** cards the human can play or activate right now */
  playable: CardId[]
  /** card characteristics as the remote engine computed them */
  views: Record<CardId, CardView>
  /** connection state shown on the board */
  status: 'connecting' | 'starting' | 'running' | 'reconnecting' | 'over' | 'closed' | 'error'
  error?: string | null
  /** the human asked to pass until the end of the turn or until their own turn */
  skipping?: 'endOfTurn' | 'myTurn' | null
}

// ------------------------------------------------------------------ setup

export interface DeckSpec {
  name: string
  commanders: string[]
  /** Printing per commander (same order as `commanders`). */
  commanderPrints?: (CardPrint | undefined)[]
  cards: { name: string; qty: number; print?: CardPrint }[]
}

export interface PlayerSetup {
  id: PlayerId
  name: string
  isHuman: boolean
  ai?: AIProfile
  color: string
  avatar?: string
  deck: DeckSpec
}

export interface GameSetup {
  title?: string
  players: PlayerSetup[]
  /** Index of the starting player; random if omitted. */
  startingPlayer?: number
  seed?: number
  rules?: Partial<GameRules>
}

/** What a player can currently do with a card – used to highlight cards and drop zones. */
export interface PlayOption {
  kind: 'land' | 'cast' | 'activate' | 'mana'
  abilityIndex?: number
  label: string
  cost?: string
  /** Targets that must be chosen (pre-computed legal targets for drag & drop highlighting). */
  requirements?: TargetRequirement[]
  /** e.g. 'overload', 'flashback', 'adventure' */
  alternative?: string
  /** Face to use (1 = back face / adventure / right half). Pass it on to cast/playLand. */
  face?: 0 | 1
  /** kind 'mana': the colour to produce (sources that offer a choice get one option per colour) */
  color?: ManaColor
}

export type PlayableMap = Record<CardId, PlayOption[]>
