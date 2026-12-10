/**
 * Demo fixture: a 4-player game in progress. Used for /play/game/demo and for
 * developing the board without a running engine.
 */
import type { CardDef, CardInstance, GameState, PlayerState, ZoneName } from '@/engine/types'
import defsJson from './mockDefs.json'

const defs = defsJson as unknown as Record<string, CardDef>

export function createMockGame(): GameState {
  let n = 0
  const cards: Record<string, CardInstance> = {}
  const battlefield: string[] = []
  const mk = (defKey: string, owner: string, zone: ZoneName, extra: Partial<CardInstance> = {}): string => {
    const id = `c${++n}`
    cards[id] = { id, defKey, owner, controller: owner, zone, tapped: false, summoningSick: false, damage: 0, counters: {}, modifiers: [], ...extra }
    if (zone === 'battlefield') battlefield.push(id)
    return id
  }
  const player = (id: string, name: string, isHuman: boolean, color: string, commander: string, life: number): PlayerState => ({
    id, name, isHuman, color, life, poison: 0, commanderDamage: {}, library: [], hand: [], graveyard: [], exile: [], command: [],
    manaPool: { W: 0, U: 0, B: 0, R: 0, G: 0, C: 0 }, landsPlayedThisTurn: 0, maxLandsPerTurn: 1, commanderIds: [], commanderCasts: {},
    counters: {}, mulligans: 0, hasKept: true, eliminated: false, deckName: commander.split(',')[0],
    ai: isHuman ? undefined : { personality: 'midrange', difficulty: 'normal' },
  })
  const players = [
    player('me', 'Du', true, '#f0b54a', "Atraxa, Praetors' Voice", 34),
    player('p1', 'Morgana', false, '#5aa7ff', 'Kinnan, Bonder Prodigy', 28),
    player('p2', 'Kael', false, '#ef5a3c', 'Krenko, Mob Boss', 40),
    player('p3', 'Ysolde', false, '#a68bd6', 'Edgar Markov', 17),
  ]
  const [me, p1, p2, p3] = players
  // me
  const cmd = mk("Atraxa, Praetors' Voice", 'me', 'command', { isCommander: true })
  me.command.push(cmd); me.commanderIds.push(cmd); me.commanderCasts[cmd] = 1
  for (const k of ['Forest', 'Forest', 'Island', 'Plains', 'Command Tower', 'Breeding Pool']) mk(k, 'me', 'battlefield', { tapped: k === 'Forest' })
  mk('Sol Ring', 'me', 'battlefield')
  mk('Arcane Signet', 'me', 'battlefield', { tapped: true })
  mk('Llanowar Elves', 'me', 'battlefield')
  mk('Serra Angel', 'me', 'battlefield', { counters: { '+1/+1': 2 } })
  mk('Eternal Witness', 'me', 'battlefield', { summoningSick: true })
  mk('Rhystic Study', 'me', 'battlefield')
  for (const k of ['Swords to Plowshares', 'Cultivate', 'Counterspell', 'Forest', 'Beast Within', 'Delver of Secrets // Insectile Aberration', 'Wrath of God']) me.hand.push(mk(k, 'me', 'hand'))
  for (let i = 0; i < 70; i++) me.library.push(mk(['Forest', 'Island', 'Plains'][i % 3], 'me', 'library'))
  me.graveyard.push(mk('Lightning Bolt', 'me', 'graveyard'), mk('Ancestral Recall', 'me', 'graveyard'))
  // p1
  const c1 = mk('Kinnan, Bonder Prodigy', 'p1', 'battlefield')
  p1.commanderIds.push(c1); cards[c1].isCommander = true; p1.commanderCasts[c1] = 1
  for (const k of ['Island', 'Island', 'Forest', 'Breeding Pool', 'Command Tower']) mk(k, 'p1', 'battlefield', { tapped: k === 'Island' })
  mk('Birds of Paradise', 'p1', 'battlefield'); mk('Sol Ring', 'p1', 'battlefield', { tapped: true }); mk('Lightning Greaves', 'p1', 'battlefield', { attachedTo: c1 })
  for (let i = 0; i < 5; i++) p1.hand.push(mk('Island', 'p1', 'hand'))
  for (let i = 0; i < 72; i++) p1.library.push(mk('Island', 'p1', 'library'))
  // p2
  const c2 = mk('Krenko, Mob Boss', 'p2', 'command', { isCommander: true })
  p2.command.push(c2); p2.commanderIds.push(c2)
  for (const k of ['Mountain', 'Mountain', 'Mountain', 'Mountain']) mk(k, 'p2', 'battlefield')
  mk('Goblin Instigator', 'p2', 'battlefield'); mk('Goblin Instigator', 'p2', 'battlefield', { tapped: true }); mk('Shivan Dragon', 'p2', 'battlefield', { damage: 2 })
  for (let i = 0; i < 6; i++) p2.hand.push(mk('Mountain', 'p2', 'hand'))
  for (let i = 0; i < 74; i++) p2.library.push(mk('Mountain', 'p2', 'library'))
  p2.graveyard.push(mk('Lightning Bolt', 'p2', 'graveyard'))
  // p3
  const c3 = mk('Edgar Markov', 'p3', 'battlefield', { tapped: true })
  p3.commanderIds.push(c3); cards[c3].isCommander = true; p3.commanderCasts[c3] = 2
  for (const k of ['Swamp', 'Swamp', 'Plains', 'Mountain', 'Command Tower', 'Swamp']) mk(k, 'p3', 'battlefield')
  mk('Vampire Nighthawk', 'p3', 'battlefield'); mk('Vampire Nighthawk', 'p3', 'battlefield')
  for (let i = 0; i < 3; i++) p3.hand.push(mk('Swamp', 'p3', 'hand'))
  for (let i = 0; i < 64; i++) p3.library.push(mk('Swamp', 'p3', 'library'))
  me.commanderDamage[c3] = 9

  const now = Date.now()
  return {
    version: 1, id: 'demo', title: 'Demo-Partie', createdAt: now, updatedAt: now, rng: 42,
    players, cards, defs, battlefield, stack: [], turn: 7, activePlayerId: 'me', step: 'main1', priorityPlayerId: 'me', passed: [],
    combat: null, pending: null, log: [
      { id: 1, turn: 6, kind: 'turn', text: 'Zug 6 – Ysolde', playerId: 'p3' },
      { id: 2, turn: 6, kind: 'combat', text: 'Edgar Markov greift Du an', playerId: 'p3' },
      { id: 3, turn: 6, kind: 'damage', text: 'Edgar Markov fügt Du 4 Schaden zu', playerId: 'p3' },
      { id: 4, turn: 7, kind: 'turn', text: 'Zug 7 – Du', playerId: 'me' },
      { id: 5, turn: 7, kind: 'zone', text: 'Du zieht eine Karte', playerId: 'me' },
    ],
    events: [], finished: false, winnerId: null,
    rules: { startingLife: 40, commanderDamageLimit: 21, freeFirstMulligan: true, autoCommanderReturn: true, autoPass: true, humanStops: [] },
    nextId: n + 1,
    stats: Object.fromEntries(players.map((p) => [p.id, { damageDealt: 0, cardsDrawn: 0, spellsCast: 0, creaturesKilled: 0, lifeHistory: [{ turn: 0, life: 40 }, { turn: 3, life: 38 }, { turn: 6, life: p.life }] }])),
  }
}
