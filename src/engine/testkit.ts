/**
 * Test helpers (offline fixtures in Forge script format). Only imported by *.test.ts files.
 */
import { produce } from 'immer'
import type { CardDef, CardId, GameAction, GameSetup, GameState, PlayerId, ZoneName } from './types'
import type { Color } from '@/lib/scryfall'
import { applyAction, createGame, humanToAct, step } from './index'
import { parseScript } from './forge/parse'
import { parseTypeLine } from './views'
import { costCmc, parseManaCost } from './mana'
import { internal } from './util'
import { moveCard } from './core'

function toScryfallCost(forge: string): string {
  if (!forge || forge === 'no cost') return ''
  return forge.split(/\s+/).map((x) => `{${x}}`).join('')
}

/** Build a CardDef from a Forge script text. */
export function defFromScript(text: string, extra: Partial<CardDef> = {}): CardDef {
  const sc = parseScript(text)
  if (!sc) throw new Error('bad script')
  const types = sc.types ?? ''
  const words = types.split(/\s+/)
  const cardTypes = ['Creature', 'Artifact', 'Enchantment', 'Land', 'Planeswalker', 'Instant', 'Sorcery', 'Battle']
  const supers = words.filter((w) => ['Legendary', 'Basic', 'Snow'].includes(w))
  const ts = words.filter((w) => cardTypes.includes(w))
  const subs = words.filter((w) => !supers.includes(w) && !ts.includes(w))
  const typeLine = `${[...supers, ...ts].join(' ')}${subs.length ? ` — ${subs.join(' ')}` : ''}`
  const manaCost = toScryfallCost(sc.manaCost ?? '')
  const colors = [...new Set((sc.manaCost ?? '').split(/[\s/]+/).filter((x) => ['W', 'U', 'B', 'R', 'G'].includes(x)))] as Color[]
  const [p, t] = (sc.pt ?? '').split('/')
  const tl = parseTypeLine(typeLine)
  return {
    key: sc.name,
    name: sc.name,
    scryfallId: `test-${sc.name}`,
    manaCost,
    cmc: costCmc(parseManaCost(manaCost)),
    typeLine,
    supertypes: tl.supertypes,
    types: tl.types,
    subtypes: tl.subtypes,
    oracleText: '',
    power: p || undefined,
    toughness: t || undefined,
    loyalty: sc.loyalty,
    colors,
    colorIdentity: colors,
    keywords: sc.keywords.filter((k) => !k.includes(':')),
    image: { small: '', normal: '', artCrop: '' },
    layout: 'normal',
    set: 'tst',
    rarity: 'common',
    script: sc,
    ...extra,
  }
}

const S = (lines: string[]) => lines.join('\n')

export const FIXTURES: Record<string, CardDef> = {}
const add = (d: CardDef) => {
  FIXTURES[d.name] = d
}

for (const [n, t] of [['Forest', 'Forest'], ['Island', 'Island'], ['Mountain', 'Mountain'], ['Plains', 'Plains'], ['Swamp', 'Swamp']]) {
  add(defFromScript(S([`Name:${n}`, 'ManaCost:no cost', `Types:Basic Land ${t}`])))
}
add(defFromScript(S(['Name:Grizzly Bears', 'ManaCost:1 G', 'Types:Creature Bear', 'PT:2/2'])))
add(defFromScript(S(['Name:Colossal Dreadmaw', 'ManaCost:4 G G', 'Types:Creature Dinosaur', 'PT:6/6', 'K:Trample'])))
add(defFromScript(S(['Name:Serra Angel', 'ManaCost:3 W W', 'Types:Creature Angel', 'PT:4/4', 'K:Flying', 'K:Vigilance'])))
add(defFromScript(S(['Name:Typhoid Rats', 'ManaCost:B', 'Types:Creature Rat', 'PT:1/1', 'K:Deathtouch'])))
add(defFromScript(S(['Name:Silver Knight', 'ManaCost:W W', 'Types:Creature Human Knight', 'PT:2/2', 'K:First Strike'])))
add(defFromScript(S(['Name:Vampire Nighthawk', 'ManaCost:1 B B', 'Types:Creature Vampire Shaman', 'PT:2/3', 'K:Flying', 'K:Deathtouch', 'K:Lifelink'])))
add(defFromScript(S(['Name:Llanowar Elves', 'ManaCost:G', 'Types:Creature Elf Druid', 'PT:1/1', 'A:AB$ Mana | Cost$ T | Produced$ G | SpellDescription$ Add {G}.'])))
add(defFromScript(S(['Name:Sol Ring', 'ManaCost:1', 'Types:Artifact', 'A:AB$ Mana | Cost$ T | Produced$ C | Amount$ 2 | SpellDescription$ Add {C}{C}.'])))
add(defFromScript(S(['Name:Simic Signet', 'ManaCost:2', 'Types:Artifact', 'A:AB$ Mana | Cost$ 1 T | Produced$ G U | SpellDescription$ Add {G}{U}.'])))
add(defFromScript(S([
  'Name:Elvish Visionary', 'ManaCost:1 G', 'Types:Creature Elf Shaman', 'PT:1/1',
  'T:Mode$ ChangesZone | Origin$ Any | Destination$ Battlefield | ValidCard$ Card.Self | Execute$ TrigDraw | TriggerDescription$ When CARDNAME enters, draw a card.',
  'SVar:TrigDraw:DB$ Draw | Defined$ You | NumCards$ 1',
])))
add(defFromScript(S([
  'Name:Goblin Instigator', 'ManaCost:1 R', 'Types:Creature Goblin Rogue', 'PT:1/1',
  'T:Mode$ ChangesZone | Origin$ Any | Destination$ Battlefield | ValidCard$ Card.Self | Execute$ TrigToken | TriggerDescription$ When CARDNAME enters, create a 1/1 red Goblin creature token.',
  'SVar:TrigToken:DB$ Token | TokenAmount$ 1 | TokenScript$ r_1_1_goblin | TokenOwner$ You',
])))
add(defFromScript(S(['Name:Lightning Bolt', 'ManaCost:R', 'Types:Instant', 'A:SP$ DealDamage | ValidTgts$ Any | NumDmg$ 3 | SpellDescription$ CARDNAME deals 3 damage to any target.'])))
add(defFromScript(S(['Name:Counterspell', 'ManaCost:U U', 'Types:Instant', 'A:SP$ Counter | TargetType$ Spell | ValidTgts$ Card | SpellDescription$ Counter target spell.'])))
add(defFromScript(S(['Name:Wrath of God', 'ManaCost:2 W W', 'Types:Sorcery', 'A:SP$ DestroyAll | ValidCards$ Creature | SpellDescription$ Destroy all creatures.'])))
add(defFromScript(S(['Name:Divination', 'ManaCost:2 U', 'Types:Sorcery', 'A:SP$ Draw | NumCards$ 2 | SpellDescription$ Draw two cards.'])))
add(defFromScript(S(['Name:Giant Growth', 'ManaCost:G', 'Types:Instant', 'A:SP$ Pump | ValidTgts$ Creature | NumAtt$ +3 | NumDef$ +3 | SpellDescription$ Target creature gets +3/+3 until end of turn.'])))
add(defFromScript(S(['Name:Rampant Growth', 'ManaCost:1 G', 'Types:Sorcery', 'A:SP$ ChangeZone | Origin$ Library | Destination$ Battlefield | ChangeType$ Land.Basic | ChangeNum$ 1 | Tapped$ True | SpellDescription$ Search your library for a basic land card.'])))
add(defFromScript(S(['Name:Opt', 'ManaCost:U', 'Types:Instant', 'A:SP$ Scry | ScryNum$ 1 | SubAbility$ DBDraw | SpellDescription$ Scry 1. Draw a card.', 'SVar:DBDraw:DB$ Draw | NumCards$ 1'])))
add(defFromScript(S([
  'Name:Swords to Plowshares', 'ManaCost:W', 'Types:Instant',
  'A:SP$ ChangeZone | ValidTgts$ Creature | TgtPrompt$ Select target creature | Origin$ Battlefield | Destination$ Exile | SubAbility$ DBGainLife | SpellDescription$ Exile target creature. Its controller gains life equal to its power.',
  'SVar:DBGainLife:DB$ GainLife | Defined$ TargetedController | LifeAmount$ X',
  'SVar:X:Targeted$CardPower',
])))
add(defFromScript(S([
  'Name:Fire Charm', 'ManaCost:R', 'Types:Instant',
  'A:SP$ Charm | Choices$ DBDmg,DBDraw',
  'SVar:DBDmg:DB$ DealDamage | ValidTgts$ Creature | NumDmg$ 2 | SpellDescription$ CARDNAME deals 2 damage to target creature.',
  'SVar:DBDraw:DB$ Draw | NumCards$ 1 | SpellDescription$ Draw a card.',
])))
add(defFromScript(S([
  'Name:Temple Garden', 'ManaCost:no cost', 'Types:Land Forest Plains',
  'R:Event$ Moved | ValidCard$ Card.Self | Destination$ Battlefield | ReplaceWith$ DBTap | ReplacementResult$ Updated | Description$ As CARDNAME enters, you may pay 2 life. If you don\'t, it enters tapped.',
  'SVar:DBTap:DB$ Tap | ETB$ True | Defined$ Self | UnlessCost$ PayLife<2> | UnlessPayer$ You | UnlessAI$ Shockland',
])))
add(defFromScript(S(['Name:Legend Bear', 'ManaCost:1 G', 'Types:Legendary Creature Bear', 'PT:2/2'])))
add(defFromScript(S([
  'Name:Pacifism', 'ManaCost:1 W', 'Types:Enchantment Aura', 'K:Enchant creature',
  'A:SP$ Attach | Cost$ 1 W | ValidTgts$ Creature | AILogic$ Curse',
  'S:Mode$ Continuous | Affected$ Creature.EnchantedBy | AddHiddenKeyword$ CARDNAME can\'t attack or block. | Description$ Enchanted creature can\'t attack or block.',
])))
add(defFromScript(S([
  'Name:Bonesplitter', 'ManaCost:1', 'Types:Artifact Equipment', 'K:Equip:1',
  'S:Mode$ Continuous | Affected$ Creature.EquippedBy | AddPower$ 2 | Description$ Equipped creature gets +2/+0.',
])))
add(defFromScript(S([
  'Name:Glorious Anthem', 'ManaCost:1 W W', 'Types:Enchantment',
  'S:Mode$ Continuous | Affected$ Creature.YouCtrl | AddPower$ 1 | AddToughness$ 1 | Description$ Creatures you control get +1/+1.',
])))
add(defFromScript(S([
  'Name:Test Walker', 'ManaCost:2 R', 'Types:Legendary Planeswalker Test', 'Loyalty:3',
  'A:AB$ Draw | Cost$ AddCounter<1/LOYALTY> | Planeswalker$ True | NumCards$ 1 | SpellDescription$ Draw a card.',
  'A:AB$ DealDamage | Cost$ SubCounter<2/LOYALTY> | Planeswalker$ True | ValidTgts$ Creature | NumDmg$ 3 | SpellDescription$ CARDNAME deals 3 damage to target creature.',
])))
add(defFromScript(S(['Name:Kraul Commander', 'ManaCost:2 G G', 'Types:Legendary Creature Insect Warrior', 'PT:4/4'])))
add(defFromScript(S(['Name:Ember Commander', 'ManaCost:2 R R', 'Types:Legendary Creature Human Warrior', 'PT:3/3', 'K:Haste'])))
add(defFromScript(S([
  'Name:Mind Rot', 'ManaCost:2 B', 'Types:Sorcery',
  'A:SP$ Discard | ValidTgts$ Player | NumCards$ 2 | Mode$ TgtChoose | SpellDescription$ Target player discards two cards.',
])))
add(defFromScript(S([
  'Name:Prosperity Elf', 'ManaCost:2 G', 'Types:Creature Elf', 'PT:2/2',
  'T:Mode$ Phase | Phase$ Upkeep | ValidPlayer$ You | TriggerZones$ Battlefield | Execute$ TrigGain | TriggerDescription$ At the beginning of your upkeep, you gain 1 life.',
  'SVar:TrigGain:DB$ GainLife | Defined$ You | LifeAmount$ 1',
])))
add(defFromScript(S([
  'Name:Mizzium Test', 'ManaCost:R', 'Types:Sorcery', 'K:Overload:3 R',
  'A:SP$ DealDamage | ValidTgts$ Creature.OppCtrl | TgtPrompt$ Select target creature you don\'t control | NumDmg$ 4 | SpellDescription$ CARDNAME deals 4 damage to target creature you don\'t control.',
])))
add(defFromScript(S([
  'Name:Gempalm Test', 'ManaCost:1 R', 'Types:Creature Goblin', 'PT:2/1', 'K:Cycling:1 R',
  'T:Mode$ Cycled | ValidCard$ Card.Self | Execute$ TrigDamage | TriggerDescription$ When you cycle CARDNAME, it deals 2 damage to target creature.',
  'SVar:TrigDamage:DB$ DealDamage | ValidTgts$ Creature | NumDmg$ 2',
])))
add(defFromScript(S([
  'Name:Target Watcher', 'ManaCost:1 G', 'Types:Creature Elf', 'PT:1/4',
  'T:Mode$ BecomesTarget | ValidTarget$ Card.Self | ValidSource$ Spell | TriggerZones$ Battlefield | Execute$ TrigDraw | TriggerDescription$ Whenever CARDNAME becomes the target of a spell, draw a card.',
  'SVar:TrigDraw:DB$ Draw | Defined$ You | NumCards$ 1',
])))
add(defFromScript(S([
  'Name:Repeat Test', 'ManaCost:B', 'Types:Sorcery',
  'A:SP$ RepeatEach | RepeatPlayers$ Player | RepeatSubAbility$ DBLose | SpellDescription$ Each player loses 2 life.',
  'SVar:DBLose:DB$ LoseLife | Defined$ Remembered | LifeAmount$ 2',
])))
add(defFromScript(S([
  'Name:Counter Doubler', 'ManaCost:G', 'Types:Instant',
  'A:SP$ MultiplyCounter | ValidTgts$ Creature | CounterType$ P1P1 | SpellDescription$ Double the number of +1/+1 counters on target creature.',
])))
add(defFromScript(S([
  'Name:Twincast Test', 'ManaCost:U U', 'Types:Instant',
  'A:SP$ CopySpellAbility | TargetType$ Spell | ValidTgts$ Instant,Sorcery | SpellDescription$ Copy target instant or sorcery spell.',
])))
add(defFromScript(S([
  'Name:Warchief Test', 'ManaCost:1 R R', 'Types:Creature Goblin', 'PT:2/2',
  'S:Mode$ ReduceCost | ValidCard$ Goblin | Type$ Spell | Activator$ You | Amount$ 1 | Description$ Goblin spells you cast cost {1} less to cast.',
])))
add(defFromScript(S([
  'Name:Horn Test', 'ManaCost:1', 'Types:Artifact',
  'K:ETBReplacement:Other:ChooseCT',
  'SVar:ChooseCT:DB$ ChooseType | Defined$ You | Type$ Creature | AILogic$ MostProminentInComputerDeck | SpellDescription$ As CARDNAME enters, choose a creature type.',
  'S:Mode$ ReduceCost | ValidCard$ Creature.ChosenType | Type$ Spell | Activator$ You | Amount$ 1 | Description$ Creature spells you cast of the chosen type cost {1} less to cast.',
])))

export const ALL_DEFS: Record<string, CardDef> = FIXTURES

export function deck(cards: Record<string, number>): { name: string; qty: number }[] {
  return Object.entries(cards).map(([name, qty]) => ({ name, qty }))
}

/** Two-human (or mixed) game, mulligans kept, run to the first player's main phase. */
export function newGame(opts: {
  p1: Record<string, number>
  p2: Record<string, number>
  cmd1?: string[]
  cmd2?: string[]
  ai2?: boolean
  extra?: GameSetup['players']
  seed?: number
}): GameState {
  const setup: GameSetup = {
    title: 'Test',
    seed: opts.seed ?? 7,
    startingPlayer: 0,
    players: [
      { id: 'p1', name: 'Anna', isHuman: true, color: '#f00', deck: { name: 'A', commanders: opts.cmd1 ?? [], cards: deck(opts.p1) } },
      { id: 'p2', name: 'Ben', isHuman: !opts.ai2, ai: opts.ai2 ? { personality: 'midrange', difficulty: 'normal' } : undefined, color: '#00f', deck: { name: 'B', commanders: opts.cmd2 ?? [], cards: deck(opts.p2) } },
      ...(opts.extra ?? []),
    ],
  }
  let s = createGame(setup, ALL_DEFS)
  for (let i = 0; i < 50 && internal(s).phase === 'mulligan'; i++) {
    if (s.pending?.kind === 'mulligan') s = act(s, { type: 'answer', playerId: s.pending.playerId, decisionId: s.pending.id, answer: { kind: 'mulligan', keep: true } })
    else s = run(s)
  }
  return run(s)
}

export function act(s: GameState, a: GameAction): GameState {
  const r = applyAction(s, a)
  if (r.error) throw new Error(`${a.type}: ${r.error}`)
  return r.state
}

export function tryAct(s: GameState, a: GameAction): { state: GameState; error?: string } {
  return applyAction(s, a)
}

/** Step until a human must act (or nothing changes). */
export function run(s: GameState, max = 2000): GameState {
  for (let i = 0; i < max; i++) {
    if (s.finished) return s
    if (humanToAct(s)) return s
    const r = step(s)
    if (!r.changed) return r.state
    s = r.state
  }
  return s
}

/** Pass priority for whoever (human) holds it until `pred` holds. */
export function passUntil(s: GameState, pred: (s: GameState) => boolean, max = 300): GameState {
  for (let i = 0; i < max && !pred(s); i++) {
    s = run(s)
    if (pred(s) || s.finished) return s
    const h = humanToAct(s)
    if (!h) continue
    if (s.pending) {
      const d = s.pending
      if (d.kind === 'declareAttackers') s = act(s, { type: 'answer', playerId: h, decisionId: d.id, answer: { kind: 'attackers', attackers: [] } })
      else if (d.kind === 'declareBlockers') s = act(s, { type: 'answer', playerId: h, decisionId: d.id, answer: { kind: 'blockers', blocks: [] } })
      else if (d.kind === 'chooseCards') s = act(s, { type: 'answer', playerId: h, decisionId: d.id, answer: { kind: 'cards', cardIds: d.cardIds.slice(0, d.min) } })
      else throw new Error(`unexpected decision ${d.kind}`)
    } else s = act(s, { type: 'pass', playerId: h })
  }
  return s
}

/** Find a card instance by name owned by a player (optionally in a zone). */
export function find(s: GameState, pid: PlayerId, name: string, zone?: ZoneName): CardId {
  const id = Object.values(s.cards).find((c) => c.owner === pid && (s.defs[c.defKey]?.name === name || c.tokenDef?.name === name) && (!zone || c.zone === zone))?.id
  if (!id) throw new Error(`card ${name} not found for ${pid}${zone ? ` in ${zone}` : ''}`)
  return id
}

/** Put a card into a zone without triggers (test setup). */
export function place(s: GameState, pid: PlayerId, name: string, zone: ZoneName, opts: { tapped?: boolean; sick?: boolean } = {}): GameState {
  return produce(s, (d) => {
    const ii = internal(d)
    const prev = ii.phase
    ii.phase = 'mulligan'
    const cands = Object.values(d.cards).filter((c) => c.owner === pid && d.defs[c.defKey]?.name === name)
    const id = (cands.find((c) => c.zone === 'library') ?? cands.find((c) => c.zone !== zone && c.zone !== 'battlefield'))?.id
    if (!id) {
      if (cands.some((c) => c.zone === zone)) {
        ii.phase = prev
        return
      }
      throw new Error(`no free ${name} for ${pid}`)
    }
    moveCard(d, id, zone, { silent: true, tapped: opts.tapped })
    if (zone === 'battlefield') d.cards[id].summoningSick = !!opts.sick
    ii.phase = prev
    ii.pendingTriggers = []
  })
}

export function edit(s: GameState, fn: (d: GameState) => void): GameState {
  return produce(s, fn)
}

export function names(s: GameState, ids: CardId[]): string[] {
  return ids.map((id) => s.defs[s.cards[id].defKey]?.name ?? s.cards[id].tokenDef?.name ?? '?')
}
