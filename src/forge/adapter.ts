/**
 * Forge's tracked objects → our GameState, so the existing board can show a game Forge runs.
 * Also the way back: answers to our decision dialogs → Forge replies.
 *
 * Only what Forge marks as visible is shown: the protocol carries the names of hidden cards
 * (opponents' hands, libraries) as well, but the board must not reveal them.
 */
import type {
  CardDef, CardId, CardInstance, CardView, CombatState, Decision, DecisionAnswer, GameEvent, GameRules, GameState, LogEntry,
  ManaPool, PlayerId, PlayerState, PlayerStats, RemotePrompt, StackItem, Step, TargetRef, ZoneName,
} from '@/engine/types'
import type { Color } from '@/lib/scryfall'
import type { FEvent, FPhase, FPrompt, FProps, FRequest, Ref } from './protocol'
import type { ForgeSession, LogLine } from './session'

/** What we know about a Forge game besides Forge's own state. Stored locally. */
export interface ForgeGameMeta {
  /** our game id ('forge-…') */
  id: string
  /** the gateway's game id */
  gameId: string
  title: string
  createdAt: number
  /** in seat order (seat 0 = the human) */
  players: { id: PlayerId; name: string; isHuman: boolean; color: string; avatar?: string; deckName?: string; ai?: PlayerState['ai'] }[]
  /** every card name in the decks, for card data and images */
  names: string[]
  /** pass priority on our own when there is nothing to play (missing in older games: the setting) */
  autoPass?: boolean
}

const PHASE: Record<FPhase, Step> = {
  UNTAP: 'untap',
  UPKEEP: 'upkeep',
  DRAW: 'draw',
  MAIN1: 'main1',
  COMBAT_BEGIN: 'beginCombat',
  COMBAT_DECLARE_ATTACKERS: 'declareAttackers',
  COMBAT_DECLARE_BLOCKERS: 'declareBlockers',
  COMBAT_FIRST_STRIKE_DAMAGE: 'firstStrikeDamage',
  COMBAT_DAMAGE: 'combatDamage',
  COMBAT_END: 'endCombat',
  MAIN2: 'main2',
  END_OF_TURN: 'end',
  CLEANUP: 'cleanup',
}

const ZONE: Record<string, ZoneName> = {
  Hand: 'hand',
  Library: 'library',
  Graveyard: 'graveyard',
  Battlefield: 'battlefield',
  Exile: 'exile',
  Command: 'command',
  Stack: 'stack',
}

/** Forge names counters differently by build (POISON, POISN, Poison …): our names, by lowercase Forge name */
const COUNTER: Record<string, string> = {
  p1p1: '+1/+1', m1m1: '-1/-1', loyalty: 'loyalty', loyal: 'loyalty', poison: 'poison', poisn: 'poison',
  energy: 'energy', enrgy: 'energy', experience: 'experience', exp: 'experience', charg: 'charge',
}
const counterName = (k: string) => COUNTER[k.toLowerCase()] ?? k.toLowerCase()

/** Forge colour bits → mana symbols */
const MANA_BITS: [number, keyof ManaPool][] = [[1, 'W'], [2, 'U'], [4, 'B'], [8, 'R'], [16, 'G'], [32, 'C']]
const COLOR_BITS: [number, Color][] = [[1, 'W'], [2, 'U'], [4, 'B'], [8, 'R'], [16, 'G']]

const SUPER = new Set(['Legendary', 'Basic', 'Snow', 'World', 'Ongoing'])
const TYPES = new Set(['Artifact', 'Battle', 'Creature', 'Enchantment', 'Instant', 'Kindred', 'Tribal', 'Land', 'Planeswalker', 'Sorcery', 'Conspiracy', 'Dungeon', 'Phenomenon', 'Plane', 'Scheme', 'Vanguard'])

export const cardKey = (ref: number): CardId => String(ref)

export function refs(list: (Ref | null)[] | null | undefined): number[] {
  return (list ?? []).filter((r): r is Ref => !!r && typeof r.ref === 'number').map((r) => r.ref)
}

function parseType(type: string) {
  const [left, right = ''] = type.split(/\s+[—–-]\s+/)
  const words = left.split(/\s+/).filter(Boolean)
  return {
    typeLine: right ? `${left} — ${right}` : left,
    supertypes: words.filter((w) => SUPER.has(w)),
    types: words.filter((w) => TYPES.has(w)),
    subtypes: right.split(/\s+/).filter(Boolean),
  }
}

const EMPTY_IMAGES = { small: '', normal: '', artCrop: '' }

/** A card definition made from what Forge says about a card (tokens, cards we have no data for). */
function forgeDef(name: string, st: FProps | undefined, token: boolean, base?: CardDef): CardDef {
  const t = parseType(String(st?.Type ?? base?.typeLine ?? ''))
  const colors = COLOR_BITS.filter(([b]) => (Number(st?.Colors ?? 0) & b) !== 0).map(([, c]) => c)
  return {
    key: `forge:${name}`,
    name,
    scryfallId: base?.scryfallId ?? '',
    manaCost: String(st?.ManaCost ?? base?.manaCost ?? ''),
    cmc: base?.cmc ?? 0,
    typeLine: t.typeLine,
    supertypes: t.supertypes,
    types: t.types,
    subtypes: t.subtypes,
    oracleText: String(st?.OracleText ?? base?.oracleText ?? '').replace(/\r\n/g, '\n'),
    power: st?.Power != null ? String(st.BasePower ?? st.Power) : base?.power,
    toughness: st?.Toughness != null ? String(st.BaseToughness ?? st.Toughness) : base?.toughness,
    colors,
    colorIdentity: colors,
    keywords: (st?.Keywords ?? []).map((k) => k.title),
    image: base?.image ?? EMPTY_IMAGES,
    layout: token ? 'token' : base?.layout ?? 'normal',
    set: String(st?.SetCode ?? base?.set ?? ''),
    rarity: base?.rarity ?? '',
    back: base?.back,
    isToken: token,
  }
}

const HIDDEN_DEF: CardDef = {
  key: 'forge:hidden',
  name: 'Verdeckte Karte',
  scryfallId: '',
  manaCost: '',
  cmc: 0,
  typeLine: '',
  supertypes: [],
  types: [],
  subtypes: [],
  oracleText: '',
  colors: [],
  colorIdentity: [],
  keywords: [],
  image: EMPTY_IMAGES,
  layout: 'normal',
  set: '',
  rarity: '',
}

export interface BuildContext {
  meta: ForgeGameMeta
  /** card data by name (Scryfall), incl. token images under `token:<lowercase name>` */
  defs: Record<string, CardDef>
}

export interface Built {
  state: GameState
  /** Forge player key ↔ our player id */
  playerOf: (key: number | undefined) => PlayerId
  keyOfPlayer: (id: PlayerId) => number | undefined
}

export function buildState(s: ForgeSession, ctx: BuildContext, prev: GameState | null): Built {
  const { meta } = ctx
  const g = s.objs.get(s.root) ?? {}
  const playerKeys = refs(g.Players)
  const idByKey = new Map<number, PlayerId>()
  playerKeys.forEach((k, i) => idByKey.set(k, meta.players[i]?.id ?? `forge-p${k}`))
  const keyById = new Map([...idByKey].map(([k, v]) => [v, k]))
  const playerOf = (key: number | undefined) => (key != null ? idByKey.get(key) ?? `forge-p${key}` : '')
  const meKey = s.me ?? playerKeys[0]
  const meId = playerOf(meKey)

  const defs: Record<string, CardDef> = { ...ctx.defs, [HIDDEN_DEF.key]: HIDDEN_DEF }
  const cards: Record<CardId, CardInstance> = {}
  const views: Record<CardId, CardView> = {}

  const seen = (key: number) => s.visible.has(key)
  /** card → the name Forge's log calls it by */
  const logNames = new Map<CardId, string>()

  const addCard = (key: number, zoneOverride?: ZoneName): CardId => {
    const id = cardKey(key)
    if (cards[id]) return id
    const o = s.objs.get(key) ?? {}
    const zone = zoneOverride ?? ZONE[String(o.Zone)] ?? 'exile'
    const visible = seen(key) || zone === 'battlefield' || zone === 'graveyard' || zone === 'exile' || zone === 'command' || zone === 'stack'
    const st = o.CurrentState ? s.objs.get(o.CurrentState.ref) : undefined
    const faceDown = !!o.Facedown || !visible
    const name = faceDown ? '' : String(st?.OracleName ?? st?.Name ?? o.OracleName ?? o.Name ?? '')
    // Forge's log uses the translated name: remember it to find the card in the log again
    const shown = faceDown ? '' : String(st?.Name ?? o.Name ?? '')
    if (shown) logNames.set(id, shown)
    const token = !!o.Token
    let defKey = HIDDEN_DEF.key
    let tokenDef: CardDef | undefined
    if (name) {
      const base = defs[name] ?? defs[name.split(' // ')[0]]
      if (base && !token) defKey = base.key
      else {
        // Forge calls tokens "Soldier Token", Scryfall "Soldier"
        const tokenBase = token ? defs[`token:${name.toLowerCase()}`] ?? defs[`token:${name.replace(/\s+Token$/i, '').toLowerCase()}`] : undefined
        tokenDef = forgeDef(name, st, token, base ?? tokenBase)
        defKey = tokenDef.key
      }
    }
    const counters: Record<string, number> = {}
    for (const [k, v] of Object.entries(o.Counters ?? {})) if (v) counters[counterName(k)] = v
    const attached = o.EntityAttachedTo?.ref
    const c: CardInstance = {
      id,
      defKey,
      owner: playerOf(o.Owner?.ref),
      controller: playerOf(o.Controller?.ref ?? o.Owner?.ref),
      zone,
      tapped: !!o.Tapped,
      summoningSick: !!o.Sickness,
      damage: Number(o.Damage ?? 0),
      counters,
      modifiers: [],
      isCommander: !!o.IsCommander,
      isToken: token,
      faceDown: !!o.Facedown,
    }
    if (tokenDef) c.tokenDef = tokenDef
    if (attached != null && !idByKey.has(attached)) c.attachedTo = cardKey(attached)
    cards[id] = c
    const def = tokenDef ?? defs[defKey] ?? HIDDEN_DEF
    if (st && name) views[id] = viewFrom(id, def, st, o)
    return id
  }

  const players: PlayerState[] = playerKeys.map((key, i) => {
    const p = s.objs.get(key) ?? {}
    const m = meta.players[i]
    const zone = (list: (Ref | null)[] | undefined, z: ZoneName) => refs(list).map((r) => addCard(r, z))
    const mana: ManaPool = { W: 0, U: 0, B: 0, R: 0, G: 0, C: 0 }
    for (const [bits, n] of Object.entries(p.Mana ?? {})) {
      const hit = MANA_BITS.find(([b]) => b === Number(bits))
      if (hit && n) mana[hit[1]] += n
    }
    const commanderDamage: Record<CardId, number> = {}
    for (const v of p.CommanderDamage ?? []) if (v?.card) commanderDamage[cardKey(v.card.ref)] = v.value
    const commanderCasts: Record<CardId, number> = {}
    for (const v of p.CommanderCast ?? []) if (v?.card) commanderCasts[cardKey(v.card.ref)] = v.value
    const prevP = prev?.players.find((x) => x.id === idByKey.get(key))
    const lost = !!p.HasLost
    return {
      id: idByKey.get(key)!,
      name: m?.name ?? String(p.Name ?? '?'),
      isHuman: key === meKey,
      ai: m?.ai,
      color: m?.color ?? '#888',
      avatar: m?.avatar,
      deckName: m?.deckName,
      life: Number(p.Life ?? 0),
      poison: Number(Object.entries(p.Counters ?? {}).find(([k]) => counterName(k) === 'poison')?.[1] ?? 0),
      commanderDamage,
      library: zone(p.Library, 'library'),
      hand: zone(p.Hand, 'hand'),
      graveyard: zone(p.Graveyard, 'graveyard'),
      exile: zone(p.Exile, 'exile'),
      command: zone(p.Command, 'command'),
      manaPool: mana,
      landsPlayedThisTurn: Number(p.NumLandThisTurn ?? 0),
      maxLandsPerTurn: Number(p.MaxLandPlay ?? 1),
      commanderIds: refs(p.Commander).map(cardKey),
      commanderCasts,
      counters: {},
      mulligans: 0,
      hasKept: true,
      eliminated: lost,
      eliminatedTurn: lost ? prevP?.eliminatedTurn ?? Number(g.Turn ?? 0) : undefined,
    }
  })
  const battlefield: CardId[] = []
  for (const key of playerKeys) battlefield.push(...refs(s.objs.get(key)?.Battlefield).map((r) => addCard(r, 'battlefield')))

  // stack: spell abilities; the spell cards themselves are in the Stack zone
  const stack: StackItem[] = refs(g.Stack).map((key) => {
    const sa = s.objs.get(key) ?? {}
    const src = sa.SourceCard?.ref
    if (src != null) addCard(src)
    const targets: TargetRef[] = [
      ...refs(sa.TargetPlayers).map((r) => ({ kind: 'player' as const, id: playerOf(r) })),
      ...refs(sa.TargetCards).map((r) => ({ kind: 'card' as const, id: addCard(r) })),
    ]
    const isSpell = !!sa.SA_IsSpell || (src != null && s.objs.get(src)?.Zone === 'Stack')
    return {
      id: cardKey(key),
      kind: isSpell ? 'spell' : Number(sa.SourceTrigger ?? -1) >= 0 ? 'trigger' : 'ability',
      sourceId: src != null ? cardKey(src) : '',
      controller: playerOf(sa.ActivatingPlayer?.ref),
      targets,
      description: String(sa.Description ?? ''),
    }
  })
  // Forge lists the newest item first; our stack has the top last
  stack.reverse()

  let combat: CombatState | null = null
  const bands = g.CombatView ?? []
  if (bands.length) {
    combat = { attackers: [], blockers: [], blocksDeclared: [] }
    for (const b of bands) {
      const atk = refs(b.attackers)
      const def = b.defender?.ref
      const target: TargetRef | null = def == null ? null : idByKey.has(def) ? { kind: 'player', id: playerOf(def) } : { kind: 'card', id: addCard(def) }
      for (const a of atk) if (target) combat.attackers.push({ cardId: addCard(a), target })
      const blockers = [...new Set([...refs(b.blockers), ...refs(b.plannedBlockers)])]
      for (const bl of blockers) if (atk[0] != null) combat.blockers.push({ blockerId: addCard(bl), attackerId: cardKey(atk[0]) })
    }
  }

  // who has to act
  // an answered prompt is gone for the board: no second click on it while Forge prepares the next one
  const prompt = s.waiting ? null : s.prompt
  const req = s.request
  const promptOpen = !!prompt && (prompt.ok.enabled || prompt.cancel.enabled || prompt.selectable.length > 0 || prompt.selectablePlayers.length > 0 || prompt.selectableStack.length > 0)
  let pending: Decision | null = null
  if (req) pending = decisionFor(req, meId, cards)
  else if (prompt?.opening === 'keep') {
    pending = { id: `forge-keep-${s.version}`, kind: 'mulligan', playerId: meId, prompt: prompt.message, mulligansTaken: 0 }
  }
  const aiPriority = playerKeys.find((k) => k !== meKey && s.objs.get(k)?.HasPriority)
  const myPriority = !pending && !!prompt?.priority && promptOpen
  const priorityPlayerId = myPriority ? meId : aiPriority != null ? playerOf(aiPriority) : null

  // Forge's attack and block prompts mark nothing as selectable: what can be clicked follows from the step
  const isCreature = (id: CardId) => /\bCreature\b/.test(String(views[id]?.types.join(' ') ?? ''))
  const combatPicks = (): string[] => {
    if (!prompt || prompt.priority) return []
    const step = PHASE[g.Phase as FPhase]
    const mine = battlefield.filter((id) => cards[id].controller === meId && isCreature(id))
    if (step === 'declareAttackers' && g.PlayerTurn?.ref === meKey) {
      const foes = players.filter((p) => p.id !== meId && !p.eliminated)
      const foeIds = new Set(foes.map((p) => p.id))
      const walkers = battlefield.filter((id) => foeIds.has(cards[id].controller) && /Planeswalker|Battle/.test(views[id]?.types.join(' ') ?? ''))
      return [
        ...mine.filter((id) => views[id]?.canAttack || s.objs.get(Number(id))?.Attacking).map((id) => `card:${id}`),
        ...foes.map((p) => `player:${p.id}`),
        ...walkers.map((id) => `card:${id}`),
      ]
    }
    if (step === 'declareBlockers' && combat?.attackers.some((a) => (a.target.kind === 'player' ? a.target.id === meId : cards[a.target.id]?.controller === meId))) {
      const attackers = combat.attackers.filter((a) => (a.target.kind === 'player' ? a.target.id === meId : cards[a.target.id]?.controller === meId)).map((a) => a.cardId)
      return [...attackers.map((id) => `card:${id}`), ...mine.filter((id) => !cards[id].tapped).map((id) => `card:${id}`)]
    }
    return []
  }
  const remotePrompt: RemotePrompt | null =
    prompt && !pending && promptOpen
      ? {
          message: prompt.message,
          ok: { label: prompt.ok.label, enabled: prompt.ok.enabled },
          cancel: { label: prompt.cancel.label, enabled: prompt.cancel.enabled, endsTurn: prompt.cancel.kind === 'endTurn' },
          priority: prompt.priority,
          paying: prompt.paying,
          selectable: [
            ...prompt.selectable.map((r) => `card:${cardKey(r.ref)}`),
            ...prompt.selectablePlayers.map((r) => `player:${playerOf(r.ref)}`),
            ...prompt.selectableStack.map((k) => `stack:${cardKey(k)}`),
            ...combatPicks(),
          ],
          highlighted: prompt.highlighted.map((k) => (idByKey.has(k) ? `player:${playerOf(k)}` : `card:${cardKey(k)}`)),
          cardId: prompt.card ? cardKey(prompt.card.ref) : undefined,
        }
      : null
  // selectable cards must exist on the board model
  for (const r of prompt?.selectable ?? []) addCard(r.ref)

  const winnerKey = s.gameOver?.winners[0] ?? (s.status === 'over' ? playerKeys.find((k) => !s.objs.get(k)?.HasLost) : undefined)
  const finished = s.status === 'over'
  const rules: GameRules = {
    startingLife: 40,
    commanderDamageLimit: 21,
    freeFirstMulligan: true,
    autoCommanderReturn: true,
    autoPass: false,
    humanStops: [],
  }
  const stats: Record<PlayerId, PlayerStats> = {}
  for (const p of players) stats[p.id] = prev?.stats[p.id] ?? { damageDealt: 0, cardsDrawn: 0, spellsCast: 0, creaturesKilled: 0, lifeHistory: [] }

  const log = readableLog(s.log, cards, logNames, players, (id) => defs[cards[id]?.defKey]?.name ?? cards[id]?.tokenDef?.name)

  const state: GameState = {
    version: 1,
    id: meta.id,
    title: meta.title,
    createdAt: meta.createdAt,
    updatedAt: Date.now(),
    rng: 0,
    players,
    cards,
    defs,
    battlefield,
    stack,
    turn: Number(g.Turn ?? 0),
    activePlayerId: playerOf(g.PlayerTurn?.ref) || meId,
    step: PHASE[g.Phase as FPhase] ?? 'untap',
    priorityPlayerId,
    passed: [],
    combat,
    pending,
    log,
    events: [],
    finished,
    winnerId: finished && winnerKey != null ? playerOf(winnerKey) : null,
    rules,
    nextId: 0,
    stats,
    remote: {
      engine: 'forge',
      prompt: remotePrompt,
      // after a rebuilt board Forge's list is out of date: offer the own hand and command zone (Forge refuses the rest)
      playable: !myPriority
        ? []
        : s.playableStale
          ? [...(players.find((p) => p.id === meId)?.hand ?? []), ...(players.find((p) => p.id === meId)?.command ?? [])]
          : s.playable.map(cardKey).filter((id) => cards[id]),
      views,
      status: s.status,
      error: s.error,
    },
  }
  return { state, playerOf, keyOfPlayer: (id) => keyById.get(id) }
}

/** Forge's log lines, made like our own: our card names with a picture, the player's colour, plain German. */
const logCache = new WeakMap<object, Map<number, LogEntry>>()
function readableLog(
  lines: LogLine[],
  cards: Record<CardId, CardInstance>,
  logNames: Map<CardId, string>,
  players: PlayerState[],
  nameOf: (id: CardId) => string | undefined,
): LogEntry[] {
  let cache = logCache.get(lines)
  if (!cache) logCache.set(lines, (cache = new Map()))
  // translated name → card, longer names first so "Llanowar Elves" wins over "Elves"
  const byName = new Map<string, CardId>()
  for (const [id, n] of logNames) {
    const prior = byName.get(n)
    // prefer what is in play or on the stack (what the log most likely talks about)
    if (!prior || (cards[id].zone === 'stack' || cards[id].zone === 'battlefield')) byName.set(n, id)
  }
  const names = [...byName.keys()].filter((n) => n.length >= 3).sort((a, b) => b.length - a.length)
  const esc = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return lines.map((l) => {
    const hit = cache!.get(l.id)
    if (hit) return hit
    let text = l.text
    const ids: CardId[] = []
    // "Kloster-Flinkspeer (143)": the number names the card
    text = text.replace(/([^,.;:()]*?)\s*\((\d+)\)/g, (all: string, before: string, num: string) => {
      const id = cardKey(Number(num))
      const shown = logNames.get(id)
      // only when the number names a card we know by that name (the name search below finds the others)
      if (!cards[id] || !shown || !before.endsWith(shown)) return cards[id] ? before : all
      ids.push(id)
      const ours = nameOf(id) ?? shown
      return `${before.slice(0, before.length - shown.length)}${ours}`
    })
    for (const n of names) {
      if (!text.includes(n)) continue
      const id = byName.get(n)!
      // a card the number already named
      if (!ids.some((x) => logNames.get(x) === n) && !ids.includes(id)) ids.push(id)
      const ours = nameOf(id)
      if (ours && ours !== n) text = text.replace(new RegExp(esc(n), 'g'), ours)
    }
    const life = /^Life: (.+?) (-?\d+) > (-?\d+)$/.exec(text)
    if (life) text = `${life[1]}: ${life[2]} → ${life[3]} Leben`
    if (l.type === 'STACK_RESOLVE' && ids[0]) {
      const n = nameOf(ids[0]) ?? ''
      const rest = text.startsWith(n) ? text.slice(n.length).replace(/^\s*-\s*/, '') : text
      // a permanent's type line says nothing: "Grizzly Bears löst auf"
      text = /^(Kreatur|Artefakt|Verzauberung|Planeswalker|Creature|Artifact|Enchantment)\b/.test(rest) || !rest ? `${n} löst auf` : `${n} löst auf: ${rest}`
    }
    if (l.type === 'TURN') text = text.replace(/^Zug (\d+) (.+)$/, 'Zug $1 · $2')
    const who = players
      .filter((p) => text.includes(p.name))
      .sort((a, b) => text.indexOf(a.name) - text.indexOf(b.name))[0]
    const entry: LogEntry = { id: l.id, turn: l.turn, kind: LOG_KIND[l.type] ?? 'info', text, ...(ids.length ? { cardIds: ids } : {}), ...(who ? { playerId: who.id } : {}) }
    // keep it once its cards were found (a later state may no longer show them)
    if (ids.length) cache!.set(l.id, entry)
    return entry
  })
}

const LOG_KIND: Record<string, LogEntry['kind']> = {
  STACK_ADD: 'cast',
  STACK_RESOLVE: 'ability',
  COMBAT: 'combat',
  DAMAGE: 'damage',
  LIFE: 'life',
  ZONE_CHANGE: 'zone',
  TURN: 'turn',
  PHASE: 'info',
  LAND: 'zone',
  GAME_OUTCOME: 'system',
  MULLIGAN: 'info',
}

function viewFrom(id: CardId, def: CardDef, st: FProps, o: FProps): CardView {
  const t = parseType(String(st.Type ?? def.typeLine ?? ''))
  const isCreature = t.types.includes('Creature')
  const keywords = (st.Keywords ?? []).map((k) => k.title)
  const haste = keywords.some((k) => /^haste$/i.test(k) || /eile/i.test(k))
  const sick = isCreature && !!o.Sickness && !haste
  const num = (v: unknown) => (v == null ? null : Number(v))
  const loyalty = st.Loyalty != null && t.types.includes('Planeswalker') ? Number(st.Loyalty) : null
  return {
    id,
    def,
    name: String(st.Name ?? def.name),
    power: isCreature ? num(st.Power) ?? 0 : num(st.Power),
    toughness: isCreature ? num(st.Toughness) ?? 0 : num(st.Toughness),
    basePower: num(st.BasePower ?? st.Power),
    baseToughness: num(st.BaseToughness ?? st.Toughness),
    loyalty,
    keywords,
    types: t.types,
    subtypes: t.subtypes,
    isCreature,
    isLand: t.types.includes('Land'),
    isPlaneswalker: t.types.includes('Planeswalker'),
    canAttack: isCreature && !o.Tapped && !sick,
    canBlock: isCreature && !o.Tapped,
    hasSummoningSickness: sick,
  }
}

// ---------------------------------------------------------------- requests ⇄ decisions

type ReqShape =
  | { as: 'option'; labels: string[]; values: unknown[] }
  | { as: 'cards'; cards: CardId[]; min: number; max: number; reveal?: boolean }
  | { as: 'modes'; labels: string[]; min: number; max: number }
  | { as: 'number'; min: number; max: number }
  | { as: 'order'; cards: CardId[] }
  | { as: 'orderItems'; items: { label: string; cardId?: CardId }[]; first?: string; last?: string }

function optionCard(o: { card?: Ref }, cards: Record<CardId, CardInstance>): CardId | null {
  if (!o.card) return null
  const id = cardKey(o.card.ref)
  return cards[id] ? id : null
}

/** How a Forge request is shown with our dialogs. */
export function shapeOf(r: FRequest, cards: Record<CardId, CardInstance>): ReqShape {
  switch (r.kind) {
    case 'option':
      return { as: 'option', labels: r.labels, values: r.labels.map((_, i) => i) }
    case 'number':
      return { as: 'number', min: r.min, max: r.max ?? r.min + 30 }
    case 'choices':
    case 'costs':
    case 'reveal': {
      const ids = r.options.map((o) => optionCard(o, cards))
      const allCards = r.options.length > 0 && ids.every(Boolean)
      if (r.kind === 'reveal') {
        if (allCards) return { as: 'cards', cards: ids as CardId[], min: 0, max: 0, reveal: true }
        return { as: 'option', labels: ['OK'], values: [r.default ?? []] }
      }
      const max = r.max < 0 ? r.options.length : r.max
      if (allCards) return { as: 'cards', cards: ids as CardId[], min: Math.max(0, r.min), max }
      if (max === 1) {
        const labels = r.options.map((o) => o.label)
        const values: unknown[] = labels.map((_, i) => [i])
        if (r.min <= 0) {
          labels.push('Nichts davon')
          values.push([])
        }
        return { as: 'option', labels, values }
      }
      return { as: 'modes', labels: r.options.map((o) => o.label), min: Math.max(0, r.min), max }
    }
    case 'order': {
      // only a full ordering (triggers, cards put back): choosing a part as well keeps Forge's proposal
      if (r.max < r.options.length || r.min < r.options.length) return { as: 'option', labels: ['Reihenfolge von Forge übernehmen'], values: [r.default] }
      const ids = r.options.map((o) => optionCard(o, cards))
      if (ids.every(Boolean) && new Set(ids).size === ids.length) return { as: 'order', cards: ids as CardId[] }
      // triggers and abilities: their text, with the card they come from
      return {
        as: 'orderItems',
        items: r.options.map((o) => {
          const id = optionCard(o, cards) ?? (o.source && cards[cardKey(o.source.ref)] ? cardKey(o.source.ref) : undefined)
          return { label: o.label || o.name || '?', ...(id ? { cardId: id } : {}) }
        }),
        first: r.top,
        last: r.bottom,
      }
    }
    default:
      return { as: 'option', labels: ['Vorschlag von Forge übernehmen'], values: ['default' in r ? r.default : null] }
  }
}

function requestTitle(r: FRequest): string {
  const t = ('message' in r && r.message) || ('title' in r && r.title) || ''
  return String(t || 'Entscheidung')
}

function decisionFor(r: FRequest, playerId: PlayerId, cards: Record<CardId, CardInstance>): Decision {
  const base = { id: `forge-req-${r.id}`, playerId, prompt: requestTitle(r), sourceCardId: 'card' in r && r.card ? cardKey(r.card.ref) : undefined }
  if (base.sourceCardId && !cards[base.sourceCardId]) base.sourceCardId = undefined
  const sh = shapeOf(r, cards)
  switch (sh.as) {
    case 'option':
      return { ...base, kind: 'chooseOption', options: sh.labels }
    case 'number':
      return { ...base, kind: 'chooseNumber', min: sh.min, max: sh.max }
    case 'cards':
      return { ...base, kind: 'chooseCards', cardIds: sh.cards, min: sh.min, max: sh.max, reveal: sh.reveal, purpose: sh.reveal ? 'dig' : 'other' }
    case 'modes':
      return { ...base, kind: 'chooseMode', options: sh.labels, min: sh.min, max: sh.max }
    case 'order':
      return { ...base, kind: 'orderCards', cardIds: sh.cards }
    case 'orderItems':
      return { ...base, kind: 'orderItems', items: sh.items, firstLabel: sh.first, lastLabel: sh.last }
  }
}

/** The reply value for an answer to a request's dialog, or undefined if it does not fit. */
export function replyFor(r: FRequest, answer: DecisionAnswer, cards: Record<CardId, CardInstance>): unknown {
  const sh = shapeOf(r, cards)
  switch (sh.as) {
    case 'option':
      return answer.kind === 'option' ? sh.values[answer.index] : undefined
    case 'number':
      return answer.kind === 'number' ? answer.value : undefined
    case 'cards':
      if (sh.reveal) return 'default' in r ? r.default : []
      return answer.kind === 'cards' ? answer.cardIds.map((id) => sh.cards.indexOf(id)).filter((i) => i >= 0) : undefined
    case 'modes':
      return answer.kind === 'modes' ? answer.indices : undefined
    case 'order':
      return answer.kind === 'cards' ? { indices: answer.cardIds.map((id) => sh.cards.indexOf(id)).filter((i) => i >= 0), remember: false } : undefined
    case 'orderItems':
      return answer.kind === 'modes' && answer.indices.length === sh.items.length ? { indices: answer.indices, remember: false } : undefined
  }
}

// ---------------------------------------------------------------- events

/** Forge events → our board events (animations, announcements). */
export function eventsFrom(evs: FEvent[], b: Built): GameEvent[] {
  const out: GameEvent[] = []
  const card = (r: unknown) => cardKey((r as Ref).ref)
  for (const e of evs) {
    switch (e.kind) {
      case 'cardMoved': {
        const ev = e as Extract<FEvent, { kind: 'cardMoved' }>
        const from = ZONE[String(ev.from?.zone)]
        const to = ZONE[String(ev.to?.zone)]
        if (from && to && b.state.cards[card(ev.card)]) out.push({ kind: 'zone', cardId: card(ev.card), from, to })
        break
      }
      case 'lifeChanged': {
        const ev = e as Extract<FEvent, { kind: 'lifeChanged' }>
        out.push({ kind: 'life', playerId: b.playerOf(ev.player.ref), delta: ev.to - ev.from })
        break
      }
      case 'playerDamaged': {
        const ev = e as Extract<FEvent, { kind: 'playerDamaged' }>
        out.push({ kind: 'damage', target: { kind: 'player', id: b.playerOf(ev.player.ref) }, amount: ev.amount, sourceId: ev.source ? card(ev.source) : undefined })
        break
      }
      case 'cardDamaged': {
        const ev = e as Extract<FEvent, { kind: 'cardDamaged' }>
        out.push({ kind: 'damage', target: { kind: 'card', id: card(ev.card) }, amount: ev.amount, sourceId: ev.source ? card(ev.source) : undefined })
        break
      }
      case 'attackersDeclared': {
        const ev = e as Extract<FEvent, { kind: 'attackersDeclared' }>
        for (const a of ev.attacks ?? []) {
          const d = a.defender?.ref
          if (d == null) continue
          const target: TargetRef = b.keyOfPlayer(b.playerOf(d)) === d ? { kind: 'player', id: b.playerOf(d) } : { kind: 'card', id: cardKey(d) }
          out.push({ kind: 'attack', attackerId: card(a.attacker), target })
        }
        break
      }
      case 'blockersDeclared': {
        const ev = e as Extract<FEvent, { kind: 'blockersDeclared' }>
        for (const x of ev.blocks ?? []) out.push({ kind: 'block', blockerId: card(x.blocker), attackerId: card(x.attacker) })
        break
      }
      case 'shuffled': {
        const ev = e as Extract<FEvent, { kind: 'shuffled' }>
        out.push({ kind: 'shuffle', playerId: b.playerOf(ev.player.ref) })
        break
      }
    }
  }
  return out
}

/**
 * What Forge's events leave out, read off the change between two states: spells cast and resolved
 * (they drive the cast / resolve animations), new tokens, cards drawn, a new turn or step.
 * Order matters for the announcements: what a resolving item did follows it, until the next cast.
 */
export function withStateEvents(prev: GameState | null, next: GameState, evs: GameEvent[]): GameEvent[] {
  if (!prev) return evs
  const head: GameEvent[] = []
  const tail: GameEvent[] = []
  if (next.turn !== prev.turn) head.push({ kind: 'turn', playerId: next.activePlayerId, turn: next.turn })
  if (next.step !== prev.step) head.push({ kind: 'step', step: next.step })
  const nowIds = new Set(next.stack.map((x) => x.id))
  const thenIds = new Set(prev.stack.map((x) => x.id))
  for (const it of prev.stack) {
    if (nowIds.has(it.id) || !it.sourceId) continue
    // a permanent spell that went anywhere but the battlefield was countered
    const c = next.cards[it.sourceId]
    const permanent = /\b(Creature|Artifact|Enchantment|Planeswalker|Battle)\b/.test(next.remote?.views[it.sourceId]?.types.join(' ') ?? '')
    if (it.kind === 'spell' && permanent && c && c.zone !== 'battlefield' && c.zone !== 'stack') head.push({ kind: 'counter', stackId: it.id })
    else head.push({ kind: 'resolve', stackId: it.id, sourceId: it.sourceId })
  }
  for (const id of next.battlefield) if (next.cards[id]?.isToken && !prev.cards[id]) tail.push({ kind: 'token', cardId: id })
  const drawn = new Map<PlayerId, number>()
  for (const e of evs) if (e.kind === 'zone' && e.from === 'library' && e.to === 'hand') drawn.set(next.cards[e.cardId]?.owner ?? '', (drawn.get(next.cards[e.cardId]?.owner ?? '') ?? 0) + 1)
  for (const [playerId, count] of drawn) if (playerId) tail.push({ kind: 'draw', playerId, count })
  for (const it of next.stack) {
    if (thenIds.has(it.id) || it.kind !== 'spell' || !it.sourceId) continue
    tail.push({ kind: 'cast', playerId: it.controller, cardId: it.sourceId })
  }
  return [...head, ...evs, ...tail]
}

/** The prompt's text without Forge's line breaks for the hint bar. */
export function promptText(p: FPrompt | null): string {
  return (p?.message ?? '').replace(/\s*\n+\s*/g, ' · ').trim()
}
