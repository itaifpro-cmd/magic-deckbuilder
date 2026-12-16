import { describe, expect, it } from 'vitest'
import { act, edit, find, names, newGame, passUntil, place, run, tryAct } from './testkit'
import { attackTargets, getCardView, getPlayable, humanToAct, previewCombat } from './index'
import { costToString, parseManaCost, planPayment } from './mana'
import { internal } from './util'
import type { GameState } from './types'

const lands = (n: number, name = 'Forest') => ({ [name]: n })


describe('mana', () => {
  it('parses Scryfall and Forge costs', () => {
    expect(costToString(parseManaCost('{2}{G}{G}'))).toBe('{2}{G}{G}')
    expect(parseManaCost('2 R').generic).toBe(2)
    const h = parseManaCost('{W/U}{B/P}{X}')
    expect(h.pips.length).toBe(2)
    expect(h.pips[1].phyrexian).toBe(true)
    expect(h.x).toBe(1)
  })

  it('pays with lands, Sol Ring and Signet', () => {
    let s = newGame({ p1: { ...lands(20), 'Sol Ring': 1, 'Simic Signet': 1, 'Colossal Dreadmaw': 1 }, p2: lands(30, 'Island') })
    s = place(s, 'p1', 'Forest', 'battlefield')
    s = place(s, 'p1', 'Forest', 'battlefield')
    s = place(s, 'p1', 'Sol Ring', 'battlefield')
    s = place(s, 'p1', 'Simic Signet', 'battlefield')
    // {4}{G}{G}: two Forests for GG, Sol Ring 2, Signet (paid by … nothing left) → impossible with signet needing 1
    expect(planPayment(s, 'p1', parseManaCost('{4}{G}{G}'))).toBeNull()
    s = place(s, 'p1', 'Forest', 'battlefield')
    const plan = planPayment(s, 'p1', parseManaCost('{4}{G}{G}'))
    expect(plan).not.toBeNull()
  })
})

describe('casting & stack', () => {
  it('casts a creature, AI-less opponent passes, creature resolves', () => {
    let s = newGame({ p1: { ...lands(30), 'Grizzly Bears': 3 }, p2: lands(30, 'Island') })
    expect(s.step).toBe('main1')
    expect(humanToAct(s)).toBe('p1')
    s = place(s, 'p1', 'Forest', 'battlefield')
    s = place(s, 'p1', 'Forest', 'battlefield')
    s = place(s, 'p1', 'Grizzly Bears', 'hand')
    const bears = find(s, 'p1', 'Grizzly Bears', 'hand')
    expect(getPlayable(s, 'p1')[bears]?.some((o) => o.kind === 'cast')).toBe(true)
    s = act(s, { type: 'cast', playerId: 'p1', cardId: bears })
    s = run(s)
    expect(s.cards[bears].zone).toBe('battlefield')
    expect(s.stack.length).toBe(0)
    expect(s.battlefield.filter((id) => s.cards[id].tapped).length).toBe(2)
  })

  it('rejects sorcery-speed spells on the opponent turn and with too little mana', () => {
    let s = newGame({ p1: { ...lands(30), 'Colossal Dreadmaw': 2 }, p2: lands(30, 'Island') })
    s = place(s, 'p1', 'Colossal Dreadmaw', 'hand')
    const id = find(s, 'p1', 'Colossal Dreadmaw', 'hand')
    expect(tryAct(s, { type: 'cast', playerId: 'p1', cardId: id }).error).toMatch(/Mana/)
  })

  it('plays one land per turn', () => {
    let s = newGame({ p1: lands(30), p2: lands(30, 'Island') })
    const hand = s.players[0].hand.filter((id) => s.defs[s.cards[id].defKey].name === 'Forest')
    s = act(s, { type: 'playLand', playerId: 'p1', cardId: hand[0] })
    expect(tryAct(s, { type: 'playLand', playerId: 'p1', cardId: hand[1] }).error).toBeTruthy()
  })

  it('Lightning Bolt asks for targets and kills a creature', () => {
    let s = newGame({ p1: { ...lands(30, 'Mountain'), 'Lightning Bolt': 2 }, p2: { ...lands(30), 'Grizzly Bears': 2 } })
    s = place(s, 'p1', 'Mountain', 'battlefield')
    s = place(s, 'p1', 'Lightning Bolt', 'hand')
    s = place(s, 'p2', 'Grizzly Bears', 'battlefield')
    const bolt = find(s, 'p1', 'Lightning Bolt', 'hand')
    const bears = find(s, 'p2', 'Grizzly Bears', 'battlefield')
    s = act(s, { type: 'cast', playerId: 'p1', cardId: bolt })
    expect(s.pending?.kind).toBe('chooseTargets')
    s = act(s, { type: 'answer', playerId: 'p1', decisionId: s.pending!.id, answer: { kind: 'targets', targets: [{ kind: 'card', id: bears }] } })
    // both players auto-pass (no responses possible) → resolved right away
    s = run(s)
    expect(s.cards[bears].zone).toBe('graveyard')
    expect(s.cards[bolt].zone).toBe('graveyard')
  })

  it('Bolt to the face with targets given directly', () => {
    let s = newGame({ p1: { ...lands(30, 'Mountain'), 'Lightning Bolt': 1 }, p2: lands(30) })
    s = place(s, 'p1', 'Mountain', 'battlefield')
    s = place(s, 'p1', 'Lightning Bolt', 'hand')
    s = act(s, { type: 'cast', playerId: 'p1', cardId: find(s, 'p1', 'Lightning Bolt', 'hand'), targets: [{ kind: 'player', id: 'p2' }] })
    s = run(s)
    expect(s.players[1].life).toBe(37)
  })

  it('Counterspell counters a spell (opponent responds)', () => {
    let s = newGame({ p1: { ...lands(30), 'Grizzly Bears': 1 }, p2: { ...lands(30, 'Island'), Counterspell: 1 } })
    s = place(s, 'p1', 'Forest', 'battlefield')
    s = place(s, 'p1', 'Forest', 'battlefield')
    s = place(s, 'p1', 'Grizzly Bears', 'hand')
    s = place(s, 'p2', 'Island', 'battlefield')
    s = place(s, 'p2', 'Island', 'battlefield')
    s = place(s, 'p2', 'Counterspell', 'hand')
    const bears = find(s, 'p1', 'Grizzly Bears', 'hand')
    s = act(s, { type: 'cast', playerId: 'p1', cardId: bears })
    s = run(s)
    // p2 has an instant option and the stack is not empty → p2 gets priority
    expect(humanToAct(s)).toBe('p2')
    const cs = find(s, 'p2', 'Counterspell', 'hand')
    s = act(s, { type: 'cast', playerId: 'p2', cardId: cs, targets: [{ kind: 'stack', id: s.stack[0].id }] })
    s = run(s)
    expect(s.cards[bears].zone).toBe('graveyard')
    expect(s.cards[cs].zone).toBe('graveyard')
    expect(s.stack.length).toBe(0)
  })

  it('charm: choose mode, then target', () => {
    let s = newGame({ p1: { ...lands(30, 'Mountain'), 'Fire Charm': 1 }, p2: { ...lands(30), 'Grizzly Bears': 1 } })
    s = place(s, 'p1', 'Mountain', 'battlefield')
    s = place(s, 'p1', 'Fire Charm', 'hand')
    s = place(s, 'p2', 'Grizzly Bears', 'battlefield')
    s = act(s, { type: 'cast', playerId: 'p1', cardId: find(s, 'p1', 'Fire Charm', 'hand') })
    expect(s.pending?.kind).toBe('chooseMode')
    s = act(s, { type: 'answer', playerId: 'p1', decisionId: s.pending!.id, answer: { kind: 'modes', indices: [0] } })
    // only one legal target → chosen automatically
    expect(s.pending).toBeNull()
    s = run(s)
    expect(s.cards[find(s, 'p2', 'Grizzly Bears')].zone).toBe('graveyard')
  })

  it('cancelling the target choice cancels the cast', () => {
    let s = newGame({ p1: { ...lands(30, 'Mountain'), 'Lightning Bolt': 1 }, p2: lands(30) })
    s = place(s, 'p1', 'Mountain', 'battlefield')
    s = place(s, 'p1', 'Lightning Bolt', 'hand')
    const bolt = find(s, 'p1', 'Lightning Bolt', 'hand')
    s = act(s, { type: 'cast', playerId: 'p1', cardId: bolt })
    s = act(s, { type: 'answer', playerId: 'p1', decisionId: s.pending!.id, answer: { kind: 'targets', targets: [] } })
    expect(s.pending).toBeNull()
    expect(s.cards[bolt].zone).toBe('hand')
    expect(humanToAct(s)).toBe('p1')
  })
})

describe('effects', () => {
  it('Swords to Plowshares exiles and gains life equal to power', () => {
    let s = newGame({ p1: { ...lands(30, 'Plains'), 'Swords to Plowshares': 1 }, p2: { ...lands(30), 'Colossal Dreadmaw': 1 } })
    s = place(s, 'p1', 'Plains', 'battlefield')
    s = place(s, 'p1', 'Swords to Plowshares', 'hand')
    s = place(s, 'p2', 'Colossal Dreadmaw', 'battlefield')
    const target = find(s, 'p2', 'Colossal Dreadmaw')
    s = act(s, { type: 'cast', playerId: 'p1', cardId: find(s, 'p1', 'Swords to Plowshares', 'hand'), targets: [{ kind: 'card', id: target }] })
    s = run(s)
    expect(s.cards[target].zone).toBe('exile')
    expect(s.players[1].life).toBe(46)
  })

  it('Wrath destroys all creatures', () => {
    let s = newGame({ p1: { ...lands(30, 'Plains'), 'Wrath of God': 1, 'Grizzly Bears': 1 }, p2: { ...lands(30), 'Grizzly Bears': 2 } })
    for (let i = 0; i < 4; i++) s = place(s, 'p1', 'Plains', 'battlefield')
    s = place(s, 'p1', 'Wrath of God', 'hand')
    s = place(s, 'p1', 'Grizzly Bears', 'battlefield')
    s = place(s, 'p2', 'Grizzly Bears', 'battlefield')
    s = place(s, 'p2', 'Grizzly Bears', 'battlefield')
    s = act(s, { type: 'cast', playerId: 'p1', cardId: find(s, 'p1', 'Wrath of God', 'hand') })
    s = run(s)
    expect(s.battlefield.filter((id) => getCardView(s, id).isCreature)).toEqual([])
  })

  it('Rampant Growth searches (human chooses) and puts the land tapped', () => {
    let s = newGame({ p1: { ...lands(30), 'Rampant Growth': 1 }, p2: lands(30, 'Island') })
    s = place(s, 'p1', 'Forest', 'battlefield')
    s = place(s, 'p1', 'Forest', 'battlefield')
    s = place(s, 'p1', 'Rampant Growth', 'hand')
    s = act(s, { type: 'cast', playerId: 'p1', cardId: find(s, 'p1', 'Rampant Growth', 'hand') })
    s = run(s)
    expect(s.pending?.kind).toBe('chooseCards')
    const d = s.pending as Extract<GameState['pending'], { kind: 'chooseCards' }>
    expect(d!.purpose).toBe('search')
    s = act(s, { type: 'answer', playerId: 'p1', decisionId: d!.id, answer: { kind: 'cards', cardIds: [d!.cardIds[0]] } })
    s = run(s)
    expect(s.cards[d!.cardIds[0]].zone).toBe('battlefield')
    expect(s.cards[d!.cardIds[0]].tapped).toBe(true)
    expect(s.battlefield.length).toBe(3)
  })

  it('Opt: scry then draw', () => {
    let s = newGame({ p1: { ...lands(30, 'Island'), Opt: 1 }, p2: lands(30) })
    s = place(s, 'p1', 'Island', 'battlefield')
    s = place(s, 'p1', 'Opt', 'hand')
    const handBefore = s.players[0].hand.length
    s = act(s, { type: 'cast', playerId: 'p1', cardId: find(s, 'p1', 'Opt', 'hand') })
    s = run(s)
    expect(s.pending?.kind).toBe('scry')
    const top = s.players[0].library[0]
    s = act(s, { type: 'answer', playerId: 'p1', decisionId: s.pending!.id, answer: { kind: 'scry', top: [], bottom: [top] } })
    s = run(s)
    expect(s.players[0].library[s.players[0].library.length - 1]).toBe(top)
    expect(s.players[0].hand.length).toBe(handBefore) // -Opt +1 card
  })

  it('ETB triggers: draw and token', () => {
    let s = newGame({ p1: { ...lands(30), 'Elvish Visionary': 1, 'Goblin Instigator': 1, Mountain: 2 }, p2: lands(30, 'Island') })
    s = place(s, 'p1', 'Forest', 'battlefield')
    s = place(s, 'p1', 'Forest', 'battlefield')
    s = place(s, 'p1', 'Mountain', 'battlefield')
    s = place(s, 'p1', 'Mountain', 'battlefield')
    s = place(s, 'p1', 'Elvish Visionary', 'hand')
    s = place(s, 'p1', 'Goblin Instigator', 'hand')
    const hand0 = s.players[0].hand.length
    s = act(s, { type: 'cast', playerId: 'p1', cardId: find(s, 'p1', 'Elvish Visionary', 'hand') })
    s = run(s)
    expect(s.players[0].hand.length).toBe(hand0) // -1 cast +1 draw
    s = act(s, { type: 'cast', playerId: 'p1', cardId: find(s, 'p1', 'Goblin Instigator', 'hand') })
    s = run(s)
    const tokens = s.battlefield.filter((id) => s.cards[id].isToken)
    expect(tokens.length).toBe(1)
    expect(getCardView(s, tokens[0]).power).toBe(1)
    expect(getCardView(s, tokens[0]).subtypes).toContain('Goblin')
  })

  it('upkeep trigger fires', () => {
    let s = newGame({ p1: { ...lands(30), 'Prosperity Elf': 1 }, p2: lands(30, 'Island') })
    s = place(s, 'p1', 'Prosperity Elf', 'battlefield')
    s = passUntil(s, (x) => x.activePlayerId === 'p1' && x.turn === 3 && x.step === 'main1')
    expect(s.players[0].life).toBe(41)
  })

  it('Mind Rot: opponent chooses discards', () => {
    let s = newGame({ p1: { ...lands(30, 'Swamp'), 'Mind Rot': 1 }, p2: lands(30) })
    for (let i = 0; i < 3; i++) s = place(s, 'p1', 'Swamp', 'battlefield')
    s = place(s, 'p1', 'Mind Rot', 'hand')
    s = act(s, { type: 'cast', playerId: 'p1', cardId: find(s, 'p1', 'Mind Rot', 'hand'), targets: [{ kind: 'player', id: 'p2' }] })
    s = run(s)
    expect(s.pending?.kind).toBe('chooseCards')
    expect(s.pending?.playerId).toBe('p2')
    const d = s.pending as Extract<GameState['pending'], { kind: 'chooseCards' }>
    s = act(s, { type: 'answer', playerId: 'p2', decisionId: d!.id, answer: { kind: 'cards', cardIds: d!.cardIds.slice(0, 2) } })
    s = run(s)
    expect(s.players[1].hand.length).toBe(5)
    expect(s.players[1].graveyard.length).toBe(2)
  })

  it('shock land: pays 2 life to enter untapped', () => {
    let s = newGame({ p1: { ...lands(29), 'Temple Garden': 1 }, p2: lands(30, 'Island') })
    s = place(s, 'p1', 'Temple Garden', 'hand')
    s = act(s, { type: 'playLand', playerId: 'p1', cardId: find(s, 'p1', 'Temple Garden', 'hand') })
    const tg = find(s, 'p1', 'Temple Garden')
    expect(s.cards[tg].tapped).toBe(false)
    expect(s.players[0].life).toBe(38)
  })
})

describe('statics, auras, equipment, planeswalkers', () => {
  it('anthem and equipment modify P/T', () => {
    let s = newGame({ p1: { ...lands(30, 'Plains'), 'Glorious Anthem': 1, Bonesplitter: 1, 'Grizzly Bears': 1 }, p2: lands(30) })
    s = place(s, 'p1', 'Glorious Anthem', 'battlefield')
    s = place(s, 'p1', 'Grizzly Bears', 'battlefield')
    s = place(s, 'p1', 'Bonesplitter', 'battlefield')
    s = place(s, 'p1', 'Plains', 'battlefield')
    const bears = find(s, 'p1', 'Grizzly Bears')
    expect(getCardView(s, bears).power).toBe(3)
    const bs = find(s, 'p1', 'Bonesplitter')
    const equip = getPlayable(s, 'p1')[bs]?.find((o) => o.kind === 'activate')
    expect(equip).toBeTruthy()
    s = act(s, { type: 'activate', playerId: 'p1', cardId: bs, abilityIndex: equip!.abilityIndex!, targets: [{ kind: 'card', id: bears }] })
    s = run(s)
    expect(s.cards[bs].attachedTo).toBe(bears)
    expect(getCardView(s, bears).power).toBe(5)
    expect(getCardView(s, bears).toughness).toBe(3)
  })

  it('Pacifism: aura targets on cast and stops attacking', () => {
    let s = newGame({ p1: { ...lands(30, 'Plains'), Pacifism: 1 }, p2: { ...lands(30), 'Grizzly Bears': 1 } })
    s = place(s, 'p1', 'Plains', 'battlefield')
    s = place(s, 'p1', 'Plains', 'battlefield')
    s = place(s, 'p1', 'Pacifism', 'hand')
    s = place(s, 'p2', 'Grizzly Bears', 'battlefield')
    const bears = find(s, 'p2', 'Grizzly Bears')
    s = act(s, { type: 'cast', playerId: 'p1', cardId: find(s, 'p1', 'Pacifism', 'hand'), targets: [{ kind: 'card', id: bears }] })
    s = run(s)
    const pac = find(s, 'p1', 'Pacifism')
    expect(s.cards[pac].zone).toBe('battlefield')
    expect(s.cards[pac].attachedTo).toBe(bears)
    expect(getCardView(s, bears).canAttack).toBe(false)
  })

  it('planeswalker loyalty abilities once per turn', () => {
    let s = newGame({ p1: { ...lands(30, 'Mountain'), 'Test Walker': 1 }, p2: { ...lands(30), 'Grizzly Bears': 1 } })
    s = place(s, 'p1', 'Test Walker', 'battlefield')
    const pw = find(s, 'p1', 'Test Walker')
    expect(s.cards[pw].counters.loyalty).toBe(3)
    s = act(s, { type: 'activate', playerId: 'p1', cardId: pw, abilityIndex: 0 })
    s = run(s)
    expect(s.cards[pw].counters.loyalty).toBe(4)
    expect(tryAct(s, { type: 'activate', playerId: 'p1', cardId: pw, abilityIndex: 0 }).error).toBeTruthy()
  })
})

describe('combat', () => {
  function toAttack(s: GameState): GameState {
    // from main1: pass to declare attackers
    s = act(s, { type: 'pass', playerId: 'p1' })
    s = run(s)
    expect(s.pending?.kind).toBe('declareAttackers')
    return s
  }

  it('unblocked attacker deals damage; blockers decision for the defending human', () => {
    let s = newGame({ p1: { ...lands(30), 'Grizzly Bears': 1 }, p2: { ...lands(30), 'Grizzly Bears': 1 } })
    s = place(s, 'p1', 'Grizzly Bears', 'battlefield')
    s = place(s, 'p2', 'Grizzly Bears', 'battlefield')
    s = toAttack(s)
    const atk = find(s, 'p1', 'Grizzly Bears')
    expect(attackTargets(s, atk)).toEqual([{ kind: 'player', id: 'p2' }])
    s = act(s, { type: 'answer', playerId: 'p1', decisionId: s.pending!.id, answer: { kind: 'attackers', attackers: [{ cardId: atk, target: { kind: 'player', id: 'p2' } }] } })
    s = run(s)
    expect(s.pending?.kind).toBe('declareBlockers')
    s = act(s, { type: 'answer', playerId: 'p2', decisionId: s.pending!.id, answer: { kind: 'blockers', blocks: [] } })
    s = run(s)
    expect(s.players[1].life).toBe(38)
    expect(s.cards[atk].tapped).toBe(true)
  })

  it('flying cannot be blocked by ground creatures; trample, deathtouch, lifelink', () => {
    let s = newGame({ p1: { ...lands(30), 'Serra Angel': 1, 'Colossal Dreadmaw': 1, 'Vampire Nighthawk': 1 }, p2: { ...lands(30), 'Grizzly Bears': 2, 'Typhoid Rats': 1 } })
    s = place(s, 'p1', 'Serra Angel', 'battlefield')
    s = place(s, 'p1', 'Colossal Dreadmaw', 'battlefield')
    s = place(s, 'p1', 'Vampire Nighthawk', 'battlefield')
    s = place(s, 'p2', 'Grizzly Bears', 'battlefield')
    s = place(s, 'p2', 'Grizzly Bears', 'battlefield')
    s = place(s, 'p2', 'Typhoid Rats', 'battlefield')
    s = toAttack(s)
    const angel = find(s, 'p1', 'Serra Angel')
    const maw = find(s, 'p1', 'Colossal Dreadmaw')
    const hawk = find(s, 'p1', 'Vampire Nighthawk')
    const P2 = { kind: 'player' as const, id: 'p2' }
    s = act(s, { type: 'answer', playerId: 'p1', decisionId: s.pending!.id, answer: { kind: 'attackers', attackers: [{ cardId: angel, target: P2 }, { cardId: maw, target: P2 }, { cardId: hawk, target: P2 }] } })
    expect(s.cards[angel].tapped).toBe(false) // vigilance
    s = run(s)
    const [b1, b2] = s.battlefield.filter((id) => s.cards[id].controller === 'p2' && s.defs[s.cards[id].defKey].name === 'Grizzly Bears')
    const rats = find(s, 'p2', 'Typhoid Rats')
    const bad = tryAct(s, { type: 'answer', playerId: 'p2', decisionId: s.pending!.id, answer: { kind: 'blockers', blocks: [{ blockerId: b1, attackerId: angel }] } })
    expect(bad.error).toBeTruthy()
    s = act(s, { type: 'answer', playerId: 'p2', decisionId: s.pending!.id, answer: { kind: 'blockers', blocks: [{ blockerId: b1, attackerId: maw }, { blockerId: rats, attackerId: maw }] } })
    s = run(s)
    // Maw (6 trample) blocked by bears (2 toughness) and rats (1): 3 trample through; rats deathtouch kill the maw
    expect(s.cards[maw].zone).toBe('graveyard')
    expect(s.cards[b1].zone).toBe('graveyard')
    expect(s.cards[rats].zone).toBe('graveyard')
    expect(s.cards[b2].zone).toBe('battlefield')
    // angel 4 + hawk 2 + trample 3 = 9
    expect(s.players[1].life).toBe(31)
    expect(s.players[0].life).toBe(42) // lifelink
  })

  it('first strike kills before regular damage', () => {
    let s = newGame({ p1: { ...lands(30), 'Silver Knight': 1 }, p2: { ...lands(30), 'Grizzly Bears': 1 } })
    s = place(s, 'p1', 'Silver Knight', 'battlefield')
    s = place(s, 'p2', 'Grizzly Bears', 'battlefield')
    s = toAttack(s)
    const k = find(s, 'p1', 'Silver Knight')
    const b = find(s, 'p2', 'Grizzly Bears')
    s = act(s, { type: 'answer', playerId: 'p1', decisionId: s.pending!.id, answer: { kind: 'attackers', attackers: [{ cardId: k, target: { kind: 'player', id: 'p2' } }] } })
    s = run(s)
    s = act(s, { type: 'answer', playerId: 'p2', decisionId: s.pending!.id, answer: { kind: 'blockers', blocks: [{ blockerId: b, attackerId: k }] } })
    s = run(s)
    expect(s.cards[b].zone).toBe('graveyard')
    expect(s.cards[k].zone).toBe('battlefield')
    expect(s.cards[k].damage).toBe(0)
  })

  it('commander damage 21 eliminates; commander returns to command zone and tax increases', () => {
    let s = newGame({ p1: lands(30), p2: lands(30, 'Island'), cmd1: ['Kraul Commander'], cmd2: [] })
    const cmd = find(s, 'p1', 'Kraul Commander')
    expect(s.cards[cmd].zone).toBe('command')
    for (let i = 0; i < 4; i++) s = place(s, 'p1', 'Forest', 'battlefield')
    s = act(s, { type: 'cast', playerId: 'p1', cardId: cmd })
    s = run(s)
    expect(s.cards[cmd].zone).toBe('battlefield')
    expect(s.players[0].commanderCasts[cmd]).toBe(1)
    // destroy it → back to command zone
    s = edit(s, (d) => {
      d.cards[cmd].damage = 10
    })
    s = passUntil(s, (x) => x.cards[cmd].zone !== 'battlefield', 5)
    expect(s.cards[cmd].zone).toBe('command')
    s = passUntil(s, (x) => x.activePlayerId === 'p1' && x.step === 'main1' && x.turn > 1)
    s = place(s, 'p1', 'Forest', 'battlefield')
    s = place(s, 'p1', 'Forest', 'battlefield')
    expect(getPlayable(s, 'p1')[cmd]?.[0]?.cost).toBe('{4}{G}{G}')
    // commander damage
    s = edit(s, (d) => {
      d.players[1].commanderDamage[cmd] = 20
    })
    s = act(s, { type: 'adjustCommanderDamage', playerId: 'p1', target: 'p2', commanderId: cmd, delta: 1 })
    expect(s.finished).toBe(true)
    expect(s.winnerId).toBe('p1')
  })
})

describe('state-based actions & misc', () => {
  it('legend rule keeps the newest', () => {
    let s = newGame({ p1: { ...lands(30), 'Legend Bear': 2 }, p2: lands(30, 'Island') })
    s = place(s, 'p1', 'Legend Bear', 'battlefield')
    s = place(s, 'p1', 'Forest', 'battlefield')
    s = place(s, 'p1', 'Forest', 'battlefield')
    s = place(s, 'p1', 'Legend Bear', 'hand')
    const second = find(s, 'p1', 'Legend Bear', 'hand')
    s = act(s, { type: 'cast', playerId: 'p1', cardId: second })
    s = run(s)
    const onBf = s.battlefield.filter((id) => s.defs[s.cards[id].defKey].name === 'Legend Bear')
    expect(onBf).toEqual([second])
  })

  it('0 life eliminates; last player standing wins', () => {
    let s = newGame({ p1: lands(30), p2: lands(30, 'Island') })
    s = act(s, { type: 'adjustLife', playerId: 'p1', target: 'p2', delta: -40 })
    expect(s.players[1].eliminated).toBe(true)
    expect(s.finished).toBe(true)
    expect(s.winnerId).toBe('p1')
  })

  it('drawing from an empty library loses', () => {
    let s = newGame({ p1: lands(30), p2: lands(8, 'Island') })
    expect(s.players[1].library.length).toBe(1)
    s = passUntil(s, (x) => x.finished || x.turn >= 5)
    expect(s.players[1].eliminated).toBe(true)
  })

  it('cleanup: human discards down to 7', () => {
    let s = newGame({ p1: lands(30), p2: lands(30, 'Island') })
    s = act(s, { type: 'draw', playerId: 'p1', count: 3 })
    s = act(s, { type: 'passUntil', playerId: 'p1', until: 'endOfTurn' })
    s = run(s)
    expect(s.pending?.kind).toBe('chooseCards')
    const d = s.pending as Extract<GameState['pending'], { kind: 'chooseCards' }>
    expect(d!.min).toBe(3)
    s = act(s, { type: 'answer', playerId: 'p1', decisionId: d!.id, answer: { kind: 'cards', cardIds: d!.cardIds.slice(0, 3) } })
    s = run(s)
    expect(s.players[0].hand.length).toBe(7)
  })

  it('manual actions: tokens, counters, move, notes', () => {
    let s = newGame({ p1: { ...lands(30), 'Grizzly Bears': 1 }, p2: lands(30, 'Island') })
    s = act(s, { type: 'createToken', playerId: 'p1', name: 'Soldier', power: 1, toughness: 1, types: 'Creature — Soldier', colors: ['W'], count: 2 })
    const toks = s.battlefield.filter((id) => s.cards[id].isToken)
    expect(toks.length).toBe(2)
    s = act(s, { type: 'adjustCounter', playerId: 'p1', cardId: toks[0], counter: '+1/+1', delta: 2 })
    expect(getCardView(s, toks[0]).power).toBe(3)
    s = act(s, { type: 'moveCard', playerId: 'p1', cardId: toks[1], to: 'graveyard' })
    expect(s.players[0].graveyard).not.toContain(toks[1]) // tokens cease to exist
    s = place(s, 'p1', 'Grizzly Bears', 'hand')
    const b = find(s, 'p1', 'Grizzly Bears', 'hand')
    s = act(s, { type: 'moveCard', playerId: 'p1', cardId: b, to: 'battlefield' })
    expect(s.cards[b].zone).toBe('battlefield')
    s = act(s, { type: 'setNote', playerId: 'p1', cardId: b, note: 'hi' })
    expect(s.cards[b].note).toBe('hi')
    expect(tryAct(s, { type: 'moveCard', playerId: 'p2', cardId: b, to: 'hand' }).error).toBeTruthy()
  })

  it('passUntil myTurn skips the opponent turn', () => {
    let s = newGame({ p1: lands(30), p2: lands(30, 'Island') })
    s = act(s, { type: 'passUntil', playerId: 'p1', until: 'myTurn' })
    s = run(s)
    // p2 (human) stops in own main phase
    expect(s.activePlayerId).toBe('p2')
    expect(s.step).toBe('main1')
    s = act(s, { type: 'passUntil', playerId: 'p2', until: 'endOfTurn' })
    s = run(s)
    // p2 has 8 cards → discard to hand size
    expect(s.pending?.kind).toBe('chooseCards')
    const d = s.pending as Extract<GameState['pending'], { kind: 'chooseCards' }>
    s = act(s, { type: 'answer', playerId: 'p2', decisionId: d!.id, answer: { kind: 'cards', cardIds: [d!.cardIds[0]] } })
    s = run(s)
    expect(s.activePlayerId).toBe('p1')
    expect(s.step).toBe('main1')
    expect(internal(s).phase).toBe('playing')
    expect(names(s, s.players[0].hand).length).toBe(8)
  })
})

describe('more effects and trigger modes', () => {
  it('overload affects every legal object without targeting', () => {
    let s = newGame({ p1: { ...lands(28, 'Mountain'), 'Mizzium Test': 1 }, p2: { ...lands(28), 'Grizzly Bears': 2 } })
    for (let i = 0; i < 4; i++) s = place(s, 'p1', 'Mountain', 'battlefield')
    s = place(s, 'p2', 'Grizzly Bears', 'battlefield')
    s = place(s, 'p2', 'Grizzly Bears', 'battlefield')
    s = place(s, 'p1', 'Mizzium Test', 'hand')
    const opts = getPlayable(s, 'p1')[find(s, 'p1', 'Mizzium Test', 'hand')] ?? []
    expect(opts.some((o) => o.kind === 'cast' && o.alternative === 'overload')).toBe(true)
    s = act(s, { type: 'cast', playerId: 'p1', cardId: find(s, 'p1', 'Mizzium Test', 'hand'), alternative: 'overload' })
    s = run(s)
    expect(s.pending).toBeNull()
    expect(names(s, s.players[1].graveyard).filter((n) => n === 'Grizzly Bears').length).toBe(2)
  })

  it('cycling draws and fires the self "Cycled" trigger', () => {
    let s = newGame({ p1: { ...lands(28, 'Mountain'), 'Gempalm Test': 1 }, p2: { ...lands(28), 'Grizzly Bears': 1 } })
    for (let i = 0; i < 2; i++) s = place(s, 'p1', 'Mountain', 'battlefield')
    s = place(s, 'p2', 'Grizzly Bears', 'battlefield')
    s = place(s, 'p1', 'Gempalm Test', 'hand')
    const gem = find(s, 'p1', 'Gempalm Test', 'hand')
    const cyc = (getPlayable(s, 'p1')[gem] ?? []).find((o) => o.kind === 'activate')
    expect(cyc).toBeTruthy()
    const hand = s.players[0].hand.length
    s = act(s, { type: 'activate', playerId: 'p1', cardId: gem, abilityIndex: (cyc as { abilityIndex: number }).abilityIndex })
    s = run(s)
    // Gempalm Test itself is in the graveyard, so the bear may be the only legal target (auto-chosen)
    if (s.pending?.kind === 'chooseTargets') {
      s = act(s, { type: 'answer', playerId: 'p1', decisionId: s.pending.id, answer: { kind: 'targets', targets: [{ kind: 'card', id: find(s, 'p2', 'Grizzly Bears') }] } })
      s = run(s)
    }
    expect(s.players[0].hand.length).toBe(hand) // -1 cycled, +1 drawn
    expect(names(s, s.players[1].graveyard)).toContain('Grizzly Bears')
  })

  it('"becomes the target" trigger', () => {
    let s = newGame({ p1: { ...lands(28, 'Mountain'), 'Lightning Bolt': 1 }, p2: { ...lands(28), 'Target Watcher': 1 } })
    s = place(s, 'p1', 'Mountain', 'battlefield')
    s = place(s, 'p2', 'Target Watcher', 'battlefield')
    s = place(s, 'p1', 'Lightning Bolt', 'hand')
    const hand = s.players[1].hand.length
    s = act(s, { type: 'cast', playerId: 'p1', cardId: find(s, 'p1', 'Lightning Bolt', 'hand'), targets: [{ kind: 'card', id: find(s, 'p2', 'Target Watcher') }] })
    s = run(s)
    expect(s.players[1].hand.length).toBe(hand + 1)
  })

  it('RepeatEach over players with Defined$ Remembered', () => {
    let s = newGame({ p1: { ...lands(28, 'Swamp'), 'Repeat Test': 1 }, p2: lands(28) })
    s = place(s, 'p1', 'Swamp', 'battlefield')
    s = place(s, 'p1', 'Repeat Test', 'hand')
    s = act(s, { type: 'cast', playerId: 'p1', cardId: find(s, 'p1', 'Repeat Test', 'hand') })
    s = run(s)
    expect(s.players.map((p) => p.life)).toEqual([38, 38])
  })

  it('MultiplyCounter doubles +1/+1 counters', () => {
    let s = newGame({ p1: { ...lands(28), 'Counter Doubler': 1, 'Grizzly Bears': 1 }, p2: lands(28) })
    s = place(s, 'p1', 'Forest', 'battlefield')
    s = place(s, 'p1', 'Grizzly Bears', 'battlefield')
    const bear = find(s, 'p1', 'Grizzly Bears')
    s = act(s, { type: 'adjustCounter', playerId: 'p1', cardId: bear, counter: '+1/+1', delta: 3 })
    s = place(s, 'p1', 'Counter Doubler', 'hand')
    s = act(s, { type: 'cast', playerId: 'p1', cardId: find(s, 'p1', 'Counter Doubler', 'hand'), targets: [{ kind: 'card', id: bear }] })
    s = run(s)
    expect(s.cards[bear].counters['+1/+1']).toBe(6)
  })

  it('copies an instant on the stack (copy leaves no card behind)', () => {
    let s = newGame({ p1: { ...lands(28, 'Mountain'), 'Lightning Bolt': 1 }, p2: { ...lands(28, 'Island'), 'Twincast Test': 1 } })
    s = place(s, 'p1', 'Mountain', 'battlefield')
    s = place(s, 'p2', 'Island', 'battlefield')
    s = place(s, 'p2', 'Island', 'battlefield')
    s = place(s, 'p1', 'Lightning Bolt', 'hand')
    s = place(s, 'p2', 'Twincast Test', 'hand')
    s = act(s, { type: 'cast', playerId: 'p1', cardId: find(s, 'p1', 'Lightning Bolt', 'hand'), targets: [{ kind: 'player', id: 'p2' }] })
    s = run(s)
    expect(s.priorityPlayerId).toBe('p2')
    const boltItem = s.stack[s.stack.length - 1]
    s = act(s, { type: 'cast', playerId: 'p2', cardId: find(s, 'p2', 'Twincast Test', 'hand'), targets: [{ kind: 'stack', id: boltItem.id }] })
    s = run(s)
    expect(s.stack.length).toBe(0)
    expect(s.players[1].life).toBe(34)
    expect(names(s, s.players[0].graveyard)).toContain('Lightning Bolt')
    expect(names(s, s.players[1].graveyard)).toContain('Twincast Test')
  })

  it('ReduceCost statics lower the generic cost', () => {
    let s = newGame({ p1: { ...lands(28, 'Mountain'), 'Warchief Test': 1, 'Goblin Instigator': 1 }, p2: lands(28) })
    s = place(s, 'p1', 'Mountain', 'battlefield')
    s = place(s, 'p1', 'Goblin Instigator', 'hand')
    const gi = find(s, 'p1', 'Goblin Instigator', 'hand')
    expect(getPlayable(s, 'p1')[gi]?.some((o) => o.kind === 'cast')).toBeFalsy()
    s = place(s, 'p1', 'Warchief Test', 'battlefield')
    const cast = getPlayable(s, 'p1')[gi]?.find((o) => o.kind === 'cast')
    expect(cast?.cost).toBe('{R}')
    s = act(s, { type: 'cast', playerId: 'p1', cardId: gi })
    s = run(s)
    expect(names(s, s.battlefield)).toContain('Goblin Instigator')
  })

  it('"choose a creature type" on entry + ChosenType cost reduction', () => {
    let s = newGame({ p1: { ...lands(20), 'Horn Test': 1, 'Grizzly Bears': 8, 'Llanowar Elves': 1 }, p2: lands(28) })
    s = place(s, 'p1', 'Forest', 'battlefield')
    s = place(s, 'p1', 'Horn Test', 'battlefield')
    expect(s.cards[find(s, 'p1', 'Horn Test')].chosenType).toBe('Bear')
    s = place(s, 'p1', 'Grizzly Bears', 'hand')
    const bear = s.players[0].hand.find((id) => s.cards[id].defKey === 'Grizzly Bears')!
    expect(getPlayable(s, 'p1')[bear]?.find((o) => o.kind === 'cast')?.cost).toBe('{G}')
  })
})

describe('combat preview & manual actions on AI objects', () => {
  it('previews damage, deaths and life totals without changing the state', () => {
    let s = newGame({ p1: { ...lands(30), 'Colossal Dreadmaw': 1, 'Vampire Nighthawk': 1, 'Silver Knight': 1 }, p2: { ...lands(30), 'Grizzly Bears': 2, 'Typhoid Rats': 1 } })
    s = place(s, 'p1', 'Colossal Dreadmaw', 'battlefield')
    s = place(s, 'p1', 'Vampire Nighthawk', 'battlefield')
    s = place(s, 'p1', 'Silver Knight', 'battlefield')
    s = place(s, 'p2', 'Grizzly Bears', 'battlefield')
    s = place(s, 'p2', 'Grizzly Bears', 'battlefield')
    s = place(s, 'p2', 'Typhoid Rats', 'battlefield')
    const maw = find(s, 'p1', 'Colossal Dreadmaw')
    const hawk = find(s, 'p1', 'Vampire Nighthawk')
    const knight = find(s, 'p1', 'Silver Knight')
    const [b1, b2] = s.battlefield.filter((id) => s.cards[id].controller === 'p2' && s.defs[s.cards[id].defKey].name === 'Grizzly Bears')
    const rats = find(s, 'p2', 'Typhoid Rats')
    const P2 = { kind: 'player' as const, id: 'p2' }
    const before = s
    const r = previewCombat(
      s,
      [{ cardId: maw, target: P2 }, { cardId: hawk, target: P2 }, { cardId: knight, target: P2 }],
      [{ blockerId: b1, attackerId: maw }, { blockerId: rats, attackerId: maw }, { blockerId: b2, attackerId: knight }],
    )!
    expect(s).toBe(before)
    expect(s.combat).toBeFalsy()
    expect(r.cards[maw].dies).toBe(true) // deathtouch rats
    expect(r.cards[b1].dies).toBe(true)
    expect(r.cards[rats].dies).toBe(true)
    expect(r.cards[b2].dies).toBe(true) // first strike knight
    expect(r.cards[knight]).toBeUndefined() // bears die before dealing damage
    expect(r.players.p2.lifeAfter).toBe(40 - 2 - 3) // hawk + trample
    expect(r.players.p1.lifeAfter).toBe(42) // lifelink
    expect(r.players.p2.dies).toBe(false)
  })

  it('preview marks a lethal attack', () => {
    let s = newGame({ p1: { ...lands(30), 'Colossal Dreadmaw': 1 }, p2: lands(30) })
    s = place(s, 'p1', 'Colossal Dreadmaw', 'battlefield')
    s = edit(s, (d) => {
      d.players[1].life = 5
    })
    const r = previewCombat(s, [{ cardId: find(s, 'p1', 'Colossal Dreadmaw'), target: { kind: 'player', id: 'p2' } }], [])!
    expect(r.players.p2).toMatchObject({ lifeBefore: 5, lifeAfter: -1, dies: true })
  })

  it('the human may move, tap, duplicate and draw for AI players – not for other humans', () => {
    let s = newGame({ p1: lands(30), p2: { ...lands(30), 'Vampire Nighthawk': 1 }, ai2: true })
    s = place(s, 'p2', 'Vampire Nighthawk', 'battlefield')
    const hawk = find(s, 'p2', 'Vampire Nighthawk')
    s = act(s, { type: 'setTapped', playerId: 'p1', cardId: hawk, tapped: true })
    expect(s.cards[hawk].tapped).toBe(true)
    s = act(s, { type: 'duplicate', playerId: 'p1', cardId: hawk })
    const copy = s.battlefield.find((id) => s.cards[id].isToken)!
    expect(s.cards[copy].controller).toBe('p2')
    expect(getCardView(s, copy).keywords.map((k) => k.toLowerCase())).toContain('lifelink')
    s = act(s, { type: 'adjustCounter', playerId: 'p1', cardId: hawk, counter: '+1/+1', delta: 1 })
    expect(getCardView(s, hawk).power).toBe(3)
    s = act(s, { type: 'moveCard', playerId: 'p1', cardId: hawk, to: 'graveyard' })
    expect(s.players[1].graveyard).toContain(hawk)
    s = act(s, { type: 'moveCard', playerId: 'p1', cardId: hawk, to: 'battlefield' })
    expect(s.cards[hawk].controller).toBe('p2') // back under its owner's control
    const hand = s.players[1].hand.length
    s = act(s, { type: 'draw', playerId: 'p1', target: 'p2', count: 2 })
    expect(s.players[1].hand.length).toBe(hand + 2)

    let h = newGame({ p1: lands(30), p2: { ...lands(30), 'Grizzly Bears': 1 } })
    h = place(h, 'p2', 'Grizzly Bears', 'battlefield')
    expect(tryAct(h, { type: 'setTapped', playerId: 'p1', cardId: find(h, 'p2', 'Grizzly Bears'), tapped: true }).error).toBeTruthy()
    expect(tryAct(h, { type: 'draw', playerId: 'p1', target: 'p2', count: 1 }).error).toBeTruthy()
  })
})
