/**
 * Triggers must only fire for the events their Forge script describes – in particular not for
 * other players' actions (AttackersDeclared/ValidAttackers, TargetsValid, Drawn/Number, player filters …).
 */
import { describe, expect, it } from 'vitest'
import { act, defFromScript, find, FIXTURES, names, newGame, passUntil, place, run } from './testkit'
import type { GameState, PlayerId } from './types'

const S = (lines: string[]) => lines.join('\n')
const addDef = (lines: string[]) => {
  const d = defFromScript(S(lines))
  FIXTURES[d.name] = d
}

// "Whenever one or more Birds you control attack, draw that many cards." (Choco-style)
addDef([
  'Name:Test Bird Leader', 'ManaCost:1 G W U', 'Types:Legendary Creature Bird', 'PT:3/5',
  'T:Mode$ AttackersDeclared | ValidAttackers$ Bird.YouCtrl | Execute$ TrigDraw | TriggerZones$ Battlefield | TriggerDescription$ Whenever one or more Birds you control attack, draw that many cards.',
  'SVar:TrigDraw:DB$ Draw | NumCards$ X',
  'SVar:X:TriggerObjectsAttackers$Amount',
])
addDef(['Name:Test Bird', 'ManaCost:1 W', 'Types:Creature Bird', 'PT:1/1'])
addDef(['Name:Test Dog', 'ManaCost:1 G', 'Types:Creature Dog', 'PT:2/2'])
addDef(['Name:Test Cat', 'ManaCost:1 G', 'Types:Creature Cat', 'PT:2/2'])
addDef([
  'Name:Test Rin', 'ManaCost:1 R G W', 'Types:Legendary Creature Dog Cat', 'PT:4/4',
  'T:Mode$ SpellCast | ValidCard$ Dog | ValidActivatingPlayer$ You | Execute$ TrigCatToken | TriggerZones$ Battlefield | TriggerDescription$ Whenever you cast a Dog spell, create a 1/1 green Cat creature token.',
  'SVar:TrigCatToken:DB$ Token | TokenScript$ g_1_1_cat | TokenOwner$ You',
  'T:Mode$ SpellCast | ValidCard$ Cat | ValidActivatingPlayer$ You | Execute$ TrigDogToken | TriggerZones$ Battlefield | TriggerDescription$ Whenever you cast a Cat spell, create a 1/1 white Dog creature token.',
  'SVar:TrigDogToken:DB$ Token | TokenScript$ w_1_1_dog | TokenOwner$ You',
])
// heroic: "Whenever you cast a spell that targets CARDNAME, put a +1/+1 counter on it."
addDef([
  'Name:Test Hero', 'ManaCost:W', 'Types:Creature Human Soldier', 'PT:1/1',
  'T:Mode$ SpellCast | ValidActivatingPlayer$ You | TargetsValid$ Card.Self | TriggerZones$ Battlefield | Execute$ TrigPut | TriggerDescription$ Heroic',
  'SVar:TrigPut:DB$ PutCounter | Defined$ Self | CounterType$ P1P1 | CounterNum$ 1',
])
addDef(['Name:Test Pump', 'ManaCost:G', 'Types:Instant', 'A:SP$ Pump | ValidTgts$ Creature | NumAtt$ +1 | NumDef$ +1 | SpellDescription$ Target creature gets +1/+1.'])
addDef(['Name:Test Draw Two', 'ManaCost:1 U', 'Types:Sorcery', 'A:SP$ Draw | NumCards$ 2 | SpellDescription$ Draw two cards.'])
// "Whenever you draw your second card each turn, gain 3 life."
addDef([
  'Name:Test Second Draw', 'ManaCost:1 U', 'Types:Enchantment',
  'T:Mode$ Drawn | ValidCard$ Card.YouCtrl | Number$ 2 | TriggerZones$ Battlefield | Execute$ TrigGain | TriggerDescription$ second card',
  'SVar:TrigGain:DB$ GainLife | LifeAmount$ 3',
])
// "At the beginning of the upkeep of enchanted creature's controller, …" (player filter with a condition)
addDef([
  'Name:Test Curse Aura', 'ManaCost:1 B', 'Types:Enchantment Aura', 'K:Enchant:Creature',
  'A:SP$ Attach | ValidTgts$ Creature | AILogic$ Curse',
  'T:Mode$ Phase | Phase$ Upkeep | ValidPlayer$ Player.EnchantedController | TriggerZones$ Battlefield | Execute$ TrigLose | TriggerDescription$ upkeep of enchanted controller',
  'SVar:TrigLose:DB$ LoseLife | Defined$ TriggeredPlayer | LifeAmount$ 1',
])

const land = (n: number, name = 'Forest') => ({ [name]: n })
const P = (id: PlayerId) => ({ kind: 'player' as const, id })
const bf = (s: GameState, pid: PlayerId) => names(s, s.battlefield.filter((id) => s.cards[id].controller === pid))

function declare(s: GameState, pid: PlayerId, attackers: string[], target: PlayerId): GameState {
  s = passUntil(s, (x) => x.pending?.kind === 'declareAttackers' && x.pending.playerId === pid)
  const ids = attackers.map((n) => find(s, pid, n, 'battlefield'))
  s = act(s, { type: 'answer', playerId: pid, decisionId: s.pending!.id, answer: { kind: 'attackers', attackers: ids.map((cardId) => ({ cardId, target: P(target) })) } })
  return run(s)
}

describe('trigger scope', () => {
  it('"Birds you control attack" ignores other players\' attacks and counts only own Birds', () => {
    let s = newGame({ p1: { ...land(30), 'Test Bird Leader': 1, 'Test Bird': 1 }, p2: { ...land(30), 'Test Bird': 1, 'Grizzly Bears': 1 } })
    s = place(s, 'p1', 'Test Bird Leader', 'battlefield')
    s = place(s, 'p1', 'Test Bird', 'battlefield')
    s = place(s, 'p2', 'Test Bird', 'battlefield')
    s = place(s, 'p2', 'Grizzly Bears', 'battlefield')
    // own attack with two Birds: draw two
    const hand0 = s.players[0].hand.length
    s = declare(s, 'p1', ['Test Bird Leader', 'Test Bird'], 'p2')
    s = passUntil(s, (x) => x.stack.length === 0 && (x.pending?.kind !== 'declareBlockers'))
    expect(s.players[0].hand.length).toBe(hand0 + 2)
    // opponent attacks with their Bird: no trigger for p1
    s = passUntil(s, (x) => x.activePlayerId === 'p2')
    const hand1 = s.players[0].hand.length
    s = declare(s, 'p2', ['Test Bird', 'Grizzly Bears'], 'p1')
    s = passUntil(s, (x) => x.activePlayerId === 'p2' && x.step === 'main2')
    expect(s.players[0].hand.length).toBe(hand1)
  })

  it('"you cast a Dog/Cat spell" only for own Dog/Cat spells', () => {
    let s = newGame({ p1: { ...land(30), 'Test Rin': 1, 'Grizzly Bears': 1, 'Test Dog': 1 }, p2: { ...land(30), 'Test Cat': 1 } })
    s = place(s, 'p1', 'Test Rin', 'battlefield')
    for (let i = 0; i < 4; i++) s = place(s, 'p1', 'Forest', 'battlefield')
    s = place(s, 'p1', 'Grizzly Bears', 'hand')
    s = place(s, 'p1', 'Test Dog', 'hand')
    s = act(s, { type: 'cast', playerId: 'p1', cardId: find(s, 'p1', 'Grizzly Bears', 'hand') })
    s = passUntil(s, (x) => x.stack.length === 0)
    expect(bf(s, 'p1').filter((n) => n === 'Cat' || n === 'Dog')).toEqual([])
    s = act(s, { type: 'cast', playerId: 'p1', cardId: find(s, 'p1', 'Test Dog', 'hand') })
    s = passUntil(s, (x) => x.stack.length === 0)
    expect(bf(s, 'p1').filter((n) => n === 'Cat')).toEqual(['Cat'])
    // opponent casts a Cat: nothing for anyone
    s = passUntil(s, (x) => x.activePlayerId === 'p2' && x.step === 'main1')
    s = place(s, 'p2', 'Forest', 'battlefield')
    s = place(s, 'p2', 'Forest', 'battlefield')
    s = place(s, 'p2', 'Test Cat', 'hand')
    s = act(s, { type: 'cast', playerId: 'p2', cardId: find(s, 'p2', 'Test Cat', 'hand') })
    s = passUntil(s, (x) => x.stack.length === 0)
    expect(bf(s, 'p1').filter((n) => n === 'Dog')).toEqual([])
    expect(bf(s, 'p2').filter((n) => n === 'Dog' || n === 'Cat')).toEqual([])
  })

  it('heroic (TargetsValid Card.Self) only when the spell targets it', () => {
    let s = newGame({ p1: { ...land(30), 'Test Hero': 1, 'Test Pump': 2, 'Grizzly Bears': 1 }, p2: land(30) })
    s = place(s, 'p1', 'Test Hero', 'battlefield')
    s = place(s, 'p1', 'Grizzly Bears', 'battlefield')
    s = place(s, 'p1', 'Forest', 'battlefield')
    s = place(s, 'p1', 'Forest', 'battlefield')
    s = place(s, 'p1', 'Test Pump', 'hand')
    const hero = find(s, 'p1', 'Test Hero')
    const bears = find(s, 'p1', 'Grizzly Bears')
    s = act(s, { type: 'cast', playerId: 'p1', cardId: find(s, 'p1', 'Test Pump', 'hand'), targets: [{ kind: 'card', id: bears }] })
    s = passUntil(s, (x) => x.stack.length === 0)
    expect(s.cards[hero].counters['+1/+1'] ?? 0).toBe(0)
    s = place(s, 'p1', 'Test Pump', 'hand')
    s = act(s, { type: 'cast', playerId: 'p1', cardId: find(s, 'p1', 'Test Pump', 'hand'), targets: [{ kind: 'card', id: hero }] })
    s = passUntil(s, (x) => x.stack.length === 0)
    expect(s.cards[hero].counters['+1/+1'] ?? 0).toBe(1)
  })

  it('"draw your second card each turn" fires once, on the second card', () => {
    let s = newGame({ p1: { ...land(30, 'Island'), 'Test Second Draw': 1, 'Test Draw Two': 2 }, p2: land(30) })
    s = place(s, 'p1', 'Test Second Draw', 'battlefield')
    s = place(s, 'p1', 'Island', 'battlefield')
    s = place(s, 'p1', 'Island', 'battlefield')
    s = place(s, 'p1', 'Test Draw Two', 'hand')
    const life = s.players[0].life
    s = act(s, { type: 'cast', playerId: 'p1', cardId: find(s, 'p1', 'Test Draw Two', 'hand') })
    s = passUntil(s, (x) => x.stack.length === 0)
    // first turn of the game: no draw step for p1, so the spell draws cards one and two → +3 once
    expect(s.players[0].life).toBe(life + 3)
  })

  it('"enchanted creature\'s controller" upkeep trigger is not shared by every player', () => {
    let s = newGame({ p1: { ...land(30, 'Swamp'), 'Test Curse Aura': 1 }, p2: { ...land(30), 'Grizzly Bears': 1 } })
    s = place(s, 'p2', 'Grizzly Bears', 'battlefield')
    s = place(s, 'p1', 'Swamp', 'battlefield')
    s = place(s, 'p1', 'Swamp', 'battlefield')
    s = place(s, 'p1', 'Test Curse Aura', 'hand')
    s = act(s, { type: 'cast', playerId: 'p1', cardId: find(s, 'p1', 'Test Curse Aura', 'hand'), targets: [{ kind: 'card', id: find(s, 'p2', 'Grizzly Bears') }] })
    s = passUntil(s, (x) => x.stack.length === 0)
    const [l1, l2] = [s.players[0].life, s.players[1].life]
    // p2's upkeep: p2 loses 1
    s = passUntil(s, (x) => x.activePlayerId === 'p2' && x.step === 'main1')
    expect(s.players[1].life).toBe(l2 - 1)
    // p1's next upkeep: nothing
    s = passUntil(s, (x) => x.activePlayerId === 'p1' && x.step === 'main1')
    expect(s.players[0].life).toBe(l1)
    expect(s.players[1].life).toBe(l2 - 1)
  })
})
