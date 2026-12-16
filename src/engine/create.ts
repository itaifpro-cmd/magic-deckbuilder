/**
 * Game creation: players, card instances, commanders in the command zone, opening hands.
 */
import type { CardDef, CardInstance, CardPrint, GameRules, GameSetup, GameState, PlayerState } from './types'
import { newInternal } from './internal'
import { emptyPool } from './mana'
import { internal, log, nextId, randInt, shuffleInPlace } from './util'

export const DEFAULT_RULES: GameRules = {
  startingLife: 40,
  commanderDamageLimit: 21,
  freeFirstMulligan: true,
  autoCommanderReturn: true,
  autoPass: true,
  humanStops: [],
}

function indexDefs(defs: Record<string, CardDef>): Map<string, CardDef> {
  const m = new Map<string, CardDef>()
  for (const [k, d] of Object.entries(defs)) {
    if (!d) continue
    m.set(k.toLowerCase(), d)
    m.set(d.name.toLowerCase(), d)
    m.set(d.key.toLowerCase(), d)
    const front = d.key.split(' // ')[0].toLowerCase()
    if (!m.has(front)) m.set(front, d)
  }
  return m
}

function findDef(idx: Map<string, CardDef>, name: string): CardDef | undefined {
  const n = name.trim().toLowerCase()
  return idx.get(n) ?? idx.get(n.split(' // ')[0]) ?? idx.get(n.replace(/\s*\(.*\)$/, ''))
}

export function createGame(setup: GameSetup, defs: Record<string, CardDef>): GameState {
  const seed = setup.seed ?? Math.floor(Math.random() * 2 ** 31)
  const rules: GameRules = { ...DEFAULT_RULES, ...(setup.rules ?? {}) }
  const now = Date.now()
  const s: GameState = {
    version: 1,
    id: `g${now.toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`,
    title: setup.title ?? 'Commander-Partie',
    createdAt: now,
    updatedAt: now,
    rng: seed | 0,
    players: [],
    cards: {},
    defs: {},
    battlefield: [],
    stack: [],
    turn: 0,
    activePlayerId: '',
    step: 'untap',
    priorityPlayerId: null,
    passed: [],
    combat: null,
    pending: null,
    log: [],
    events: [],
    finished: false,
    winnerId: null,
    rules,
    nextId: 0,
    stats: {},
    internal: newInternal(),
  }
  const idx = indexDefs(defs)
  // token definitions resolved at load time
  for (const d of Object.values(defs)) if (d && d.key.startsWith('token:')) s.defs[d.key] = d
  const missing: string[] = []
  const mk = (def: CardDef, owner: string, zone: CardInstance['zone'], print?: CardPrint): CardInstance => {
    const id = nextId(s, 'c')
    s.defs[def.key] = def
    const inst: CardInstance = { id, defKey: def.key, owner, controller: owner, zone, tapped: false, summoningSick: false, damage: 0, counters: {}, modifiers: [] }
    if (print?.image?.normal) inst.print = print
    s.cards[id] = inst
    return inst
  }
  for (const ps of setup.players) {
    const p: PlayerState = {
      id: ps.id,
      name: ps.name,
      isHuman: ps.isHuman,
      ai: ps.isHuman ? undefined : ps.ai ?? { personality: 'midrange', difficulty: 'normal' },
      color: ps.color,
      avatar: ps.avatar,
      deckName: ps.deck.name,
      life: rules.startingLife,
      poison: 0,
      commanderDamage: {},
      library: [],
      hand: [],
      graveyard: [],
      exile: [],
      command: [],
      manaPool: emptyPool(),
      landsPlayedThisTurn: 0,
      maxLandsPerTurn: 1,
      commanderIds: [],
      commanderCasts: {},
      counters: {},
      mulligans: 0,
      hasKept: false,
      eliminated: false,
      ...(ps.deck.tokenPrints?.length ? { tokenPrints: ps.deck.tokenPrints } : {}),
    }
    s.players.push(p)
    s.stats[p.id] = { damageDealt: 0, cardsDrawn: 0, spellsCast: 0, creaturesKilled: 0, lifeHistory: [] }
    const cmdNames = new Map<string, number>()
    for (const [ci, name] of ps.deck.commanders.entries()) {
      const def = findDef(idx, name)
      if (!def) {
        missing.push(name)
        continue
      }
      const inst = mk(def, p.id, 'command', ps.deck.commanderPrints?.[ci])
      inst.isCommander = true
      p.command.push(inst.id)
      p.commanderIds.push(inst.id)
      cmdNames.set(def.key, (cmdNames.get(def.key) ?? 0) + 1)
    }
    for (const entry of ps.deck.cards) {
      const def = findDef(idx, entry.name)
      if (!def) {
        missing.push(entry.name)
        continue
      }
      let qty = Math.max(0, Math.min(entry.qty, 250))
      const dup = cmdNames.get(def.key) ?? 0
      if (dup) {
        const skip = Math.min(dup, qty)
        qty -= skip
        cmdNames.set(def.key, dup - skip)
      }
      for (let i = 0; i < qty; i++) {
        const inst = mk(def, p.id, 'library', entry.print)
        p.library.push(inst.id)
      }
    }
    shuffleInPlace(s, p.library)
    for (let i = 0; i < 7 && p.library.length; i++) {
      const id = p.library.shift()!
      s.cards[id].zone = 'hand'
      p.hand.push(id)
    }
    s.stats[p.id].cardsDrawn += p.hand.length
  }
  const start = setup.startingPlayer !== undefined && setup.startingPlayer >= 0 && setup.startingPlayer < s.players.length ? setup.startingPlayer : randInt(s, s.players.length)
  s.activePlayerId = s.players[start]?.id ?? ''
  const ii = internal(s)
  ii.firstPlayer = s.activePlayerId
  ii.mulliganQueue = s.players.map((_, i) => s.players[(start + i) % s.players.length].id)
  log(s, `Neue Partie: ${s.players.map((p) => p.name).join(', ')}. ${s.players[start]?.name ?? '?'} beginnt.`, 'system')
  if (missing.length) log(s, `Nicht gefunden (ignoriert): ${[...new Set(missing)].slice(0, 12).join(', ')}${missing.length > 12 ? ' …' : ''}`, 'warn')
  return s
}
