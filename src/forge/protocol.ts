/**
 * The part of Forge's web protocol (forge-gui-web) that Command Zone uses, written down by hand.
 * Messages travel through our gateway (forge-server/gateway), which adds the gw.* messages.
 */

export interface Ref {
  ref: number
}

/** Properties of a tracked Forge object (game, player, card, card state, stack item). Only what we read. */
export interface FProps {
  // game
  Players?: (Ref | null)[]
  Turn?: number
  PlayerTurn?: Ref
  Phase?: FPhase | null
  Stack?: (Ref | null)[]
  CombatView?: FCombatBand[] | null
  GameOver?: boolean
  WinningPlayerName?: string
  // player
  Name?: string
  Life?: number
  IsAI?: boolean
  HasLost?: boolean
  HasPriority?: boolean
  Hand?: (Ref | null)[]
  Library?: (Ref | null)[]
  Battlefield?: (Ref | null)[]
  Graveyard?: (Ref | null)[]
  Exile?: (Ref | null)[]
  Command?: (Ref | null)[]
  Commander?: (Ref | null)[]
  CommanderCast?: { card: Ref; value: number }[]
  CommanderDamage?: { card: Ref; value: number }[]
  Mana?: Record<string, number>
  Counters?: Record<string, number>
  NumLandThisTurn?: number
  MaxLandPlay?: number
  // card
  Owner?: Ref
  Controller?: Ref
  Zone?: FZone
  Tapped?: boolean
  Sickness?: boolean
  Attacking?: boolean
  Blocking?: boolean
  Damage?: number
  Token?: boolean
  IsCommander?: boolean
  Facedown?: boolean
  Flipped?: boolean
  CurrentState?: Ref
  AlternateState?: Ref
  EntityAttachedTo?: Ref
  PhasedOut?: boolean
  // card state
  OracleName?: string
  ImageKey?: string
  Type?: string
  ManaCost?: string
  OracleText?: string
  RulesText?: string
  Power?: number
  Toughness?: number
  BasePower?: number
  BaseToughness?: number
  Loyalty?: string
  Keywords?: { title: string; reminder?: string; keyword?: string }[]
  SetCode?: string
  Colors?: number
  // stack item
  Description?: string
  SourceCard?: Ref
  ActivatingPlayer?: Ref
  TargetCards?: (Ref | null)[]
  TargetPlayers?: (Ref | null)[]
  Ability?: boolean
  SA_IsSpell?: boolean
  SourceTrigger?: number
  [key: string]: unknown
}

export type FPhase =
  | 'UNTAP' | 'UPKEEP' | 'DRAW' | 'MAIN1' | 'COMBAT_BEGIN' | 'COMBAT_DECLARE_ATTACKERS' | 'COMBAT_DECLARE_BLOCKERS'
  | 'COMBAT_FIRST_STRIKE_DAMAGE' | 'COMBAT_DAMAGE' | 'COMBAT_END' | 'MAIN2' | 'END_OF_TURN' | 'CLEANUP'

export type FZone = 'Hand' | 'Library' | 'Graveyard' | 'Battlefield' | 'Exile' | 'Flashback' | 'Command' | 'Stack' | 'Sideboard' | string

export interface FCombatBand {
  attackers: (Ref | null)[] | null
  defender: Ref | null
  blockers: (Ref | null)[] | null
  plannedBlockers?: (Ref | null)[] | null
}

export type FEvent =
  | { kind: 'cardMoved'; card: Ref; from?: { zone: FZone; player?: Ref }; to?: { zone: FZone; player?: Ref } }
  | { kind: 'lifeChanged'; player: Ref; from: number; to: number }
  | { kind: 'playerDamaged'; player: Ref; source?: Ref; amount: number; combat: boolean }
  | { kind: 'cardDamaged'; card: Ref; source?: Ref; amount: number }
  | { kind: 'attackersDeclared'; player: Ref; attacks: { attacker: Ref; defender?: Ref }[] }
  | { kind: 'blockersDeclared'; player: Ref; blocks: { blocker: Ref; attacker: Ref }[] }
  | { kind: 'stackAdded'; player?: Ref }
  | { kind: 'stackResolved'; player?: Ref; source?: Ref; fizzled?: boolean }
  | { kind: 'shuffled'; player: Ref }
  | { kind: 'gameStarted'; first: Ref }
  | { kind: string; [k: string]: unknown }

export interface FStateMsg {
  t: 'state'
  full: boolean
  seq: number
  root: number
  newObjects: Record<string, FProps>
  deltas: Record<string, Partial<Record<keyof FProps, unknown>>>
  visible: number[]
  localPlayers: number[]
  events: FEvent[]
}

export interface FButton {
  label: string
  enabled: boolean
  kind?: 'ok' | 'auto' | 'endTurn' | 'alphaStrike' | 'callBack'
}

export interface FPrompt {
  t: 'prompt'
  message: string
  priority: boolean
  card?: Ref
  ok: FButton
  cancel: FButton
  focusOk: boolean
  paying: boolean
  endsTurn: boolean
  selectable: Ref[]
  selectableMin: number
  selectablePlayers: Ref[]
  selectableStack: number[]
  highlighted: number[]
  opening?: 'keep' | 'bottom'
}

export interface FRequestOption {
  label: string
  card?: Ref
  name?: string
  imageKey?: string
  player?: Ref
  source?: Ref
  symbol?: string
}

export type FRequest =
  | { t: 'request'; id: number; kind: 'choices' | 'reveal' | 'costs'; message?: string; min: number; max: number; options: FRequestOption[]; selected: number[]; default: number[] }
  | { t: 'request'; id: number; kind: 'distribute'; message?: string; amount: number; perMin: number; options: FRequestOption[]; maySkip: boolean; default: number[] }
  | { t: 'request'; id: number; kind: 'manipulate'; title?: string; options: FRequestOption[]; movable: number[]; toTop: boolean; toBottom: boolean; default: number[] }
  | { t: 'request'; id: number; kind: 'number'; message?: string; min: number; max?: number; maySkip: boolean; default?: number }
  | { t: 'request'; id: number; kind: 'option'; title?: string; message?: string; card?: Ref; labels: string[]; default: number }
  | { t: 'request'; id: number; kind: 'order'; title?: string; top?: string; bottom?: string; min: number; max: number; options: FRequestOption[]; selected: number[]; card?: Ref; default: { indices: number[]; remember: boolean } }
  | { t: 'request'; id: number; kind: 'sideboard'; message?: string; default: number[] }
  | { t: 'request'; id: number; kind: 'text'; title?: string; message?: string; initial?: string; numeric: boolean; default?: string }

export type FRequestKind = FRequest['kind']

export interface FPlayable {
  t: 'playable'
  cards: Ref[]
  autoTap: Ref[]
}

export interface FLog {
  t: 'log'
  full: boolean
  entries: { entry: { type: string; message: string } }[]
}

export type ServerMsg =
  | FStateMsg
  | FPrompt
  | FRequest
  | FPlayable
  | FLog
  | { t: 'gameOver'; score: { player: Ref; won: number }[] }
  | { t: 'notice'; title?: string; message?: string; error: boolean }
  | { t: 'error'; message: string }
  | { t: 'gw.ready'; uid: string }
  | { t: 'gw.progress'; label: string }
  | { t: 'gw.created'; gameId: string }
  | { t: 'gw.error'; message: string }
  | { t: 'gw.closed'; reason: string }
  | { t: string; [k: string]: unknown }

export type ClientMsg =
  | { t: 'gw.auth'; idToken: string }
  | { t: 'gw.create'; seats: { name: string; ai: boolean; deck: string; aiProfile?: string }[]; bracket?: number }
  | { t: 'gw.resume'; gameId: string }
  | { t: 'gw.end' }
  | { t: 'ok' }
  | { t: 'cancel' }
  | { t: 'endTurn' }
  | { t: 'concede' }
  | { t: 'selectCard'; key: number; menu: boolean; x: number; y: number }
  | { t: 'selectPlayer'; key: number }
  | { t: 'selectStackItem'; key: number }
  /** Forge's phase stops of one row (mine: own turns), null: Forge's defaults */
  | { t: 'setStops'; mine: boolean; phases: string[] | null }
  | { t: 'reply'; id: number; value: unknown }
  | { t: 'dev'; action: 'dumpGameState' | 'setupGameState'; text?: string }
