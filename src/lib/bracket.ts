/**
 * Commander brackets (Wizards' power levels 1–5, beta update of 14 December 2026): the official
 * rules in short plus an estimate that is read from the cards of a deck.
 *
 * Signals that can be seen in a list:
 *  - Game Changers (lib/cardStatus, live from Scryfall), among them "Permanent Fast Mana"
 *  - mass land denial and extra-turn cards (Scryfall tagger lists `otag:mass-land-denial`,
 *    `otag:extra-turn`, cached 12 h, small built-in fallback offline)
 *  - two-card combos (EDHREC's 100 most played combos of every colour sub-identity of the deck,
 *    with the community's bracket vote; cached one day in IndexedDB)
 * Everything else (intent, speed, tutors, cEDH polish) is up to the table – the estimate says so.
 */
import { useEffect, useMemo, useState } from 'react'
import { create } from 'zustand'
import { get as idbGet, set as idbSet } from 'idb-keyval'
import { allCards, cardStatusOf, normName, useCardStatus } from './cardStatus'
import { combosForIdentity, type EdhrecColorCombo } from './edhrec'
import { deckColorIdentity, isBasicLand, type BracketLevel, type Deck, type DeckCard } from '@/store/decks'

// ------------------------------------------------------------------ official brackets (short)

export interface BracketInfo {
  n: BracketLevel
  name: string
  short: string
  text: string
  rules: string[]
  /** Game Changers allowed */
  gcLimit: number
  /** of those, cards from the Game Changers category "Permanent Fast Mana" */
  fastManaLimit: number
}

/** Commander Brackets as of the beta update of 14 December 2026. */
export const BRACKETS: BracketInfo[] = [
  {
    n: 1,
    name: 'Exhibition',
    short: 'Thema & Spaß',
    text: 'Das Thema steht über der Stärke: Decks, die eine Geschichte erzählen oder ein ausgefallenes Ziel verfolgen. Partien dauern lange, Siege kommen spät.',
    rules: ['Keine Game Changer', 'Keine Massen-Landzerstörung', 'Keine Extra-Zug-Ketten', 'Keine 2-Karten-Combos'],
    gcLimit: 0,
    fastManaLimit: 0,
  },
  {
    n: 2,
    name: 'Battlecruiser',
    short: 'Precon-Niveau',
    text: 'Ungefähr so stark wie ein aktuelles Precon: große, faire Spielzüge statt Turbo. Jeder kommt zum Zug, Partien entscheiden sich eher spät.',
    rules: ['Keine Game Changer', 'Keine Massen-Landzerstörung', 'Extra-Züge höchstens vereinzelt, keine Ketten', 'Keine 2-Karten-Combos'],
    gcLimit: 0,
    fastManaLimit: 0,
  },
  {
    n: 3,
    name: 'Clash',
    short: 'Verbessert',
    text: 'Deutlich stärker als Precons: gezielte Synergien, effiziente Karten und ein paar sehr starke Einzelkarten. Siege sind ab der mittleren Phase möglich.',
    rules: ['Bis zu 3 Game Changer', 'Kein Fast Mana von der Game-Changer-Liste', 'Keine 2-Karten-Combos', 'Keine Massen-Landzerstörung', 'Extra-Züge nicht in Ketten'],
    gcLimit: 3,
    fastManaLimit: 0,
  },
  {
    n: 4,
    name: 'High-Power',
    short: 'Stark',
    text: 'Sehr stark und effizient: Tutoren, Combos und Extra-Züge sind erlaubt, Partien können früh enden. Anders als früher gibt es eine Obergrenze für Game Changer.',
    rules: ['Bis zu 6 Game Changer', 'Davon höchstens 3 Fast Mana', '2-Karten-Combos und Extra-Züge erlaubt', 'Keine Massen-Landzerstörung'],
    gcLimit: 6,
    fastManaLimit: 3,
  },
  {
    n: 5,
    name: 'Unlimited',
    short: 'Ohne Limits',
    text: 'Alles, was die Bannliste erlaubt – vom kompromisslosen Power-Deck bis zum Turnier-Deck (cEDH). Nicht jedes Bracket-5-Deck ist cEDH; aus der Kartenliste allein lässt sich das nicht unterscheiden.',
    rules: ['Beliebig viele Game Changer', 'Massen-Landzerstörung erlaubt', 'Nur die Bannliste gilt'],
    gcLimit: Infinity,
    fastManaLimit: Infinity,
  },
]

/**
 * Game Changers in the category "Permanent Fast Mana" (December 2026): not allowed in Bracket 3,
 * at most three in Bracket 4. Scryfall has no tag for the category, so it is listed here.
 */
export const FAST_MANA_GAME_CHANGERS = [
  'Ancient Tomb', 'Chrome Mox', "Gaea's Cradle", 'Gemstone Caverns', 'Grim Monolith', "Lion's Eye Diamond",
  'Mana Vault', "Mishra's Workshop", 'Mox Amber', 'Mox Diamond', 'Mox Opal', "Serra's Sanctum",
]
const FAST_MANA = new Set(FAST_MANA_GAME_CHANGERS.map(normName))
export const isFastManaGameChanger = (name: string) => FAST_MANA.has(normName(name))

export const bracketInfo = (n: number): BracketInfo => BRACKETS[Math.min(5, Math.max(1, Math.round(n))) - 1]

// ------------------------------------------------------------------ card lists (Scryfall tagger)

const LIST_KEY = 'mf-bracket-lists-v1'
const LIST_TTL = 12 * 60 * 60 * 1000

/** Offline fallback – the classics. */
const FALLBACK_MLD = [
  'Armageddon', 'Ravages of War', 'Catastrophe', 'Jokulhaups', 'Obliterate', 'Decree of Annihilation', 'Ruination', 'Wildfire', 'Destructive Force',
  'Boom // Bust', 'Impending Disaster', 'Sunder', 'Global Ruin', 'Tectonic Break', 'Keldon Firebombers', 'Epicenter', 'Cataclysm', 'Death Cloud',
  'Myojin of Infinite Rage', 'Apocalypse', 'Devastation', 'Desolation Angel', 'Blood Moon', 'Magus of the Moon', 'Back to Basics', 'Winter Orb',
  'Static Orb', 'Rising Waters', 'Hokori, Dust Drinker', 'Worldfire', 'Worldslayer', 'Contamination', 'Infernal Darkness', 'Harbinger of the Seas',
]
const FALLBACK_TURNS = [
  'Time Warp', 'Temporal Manipulation', 'Capture of Jingzhou', 'Time Walk', "Karn's Temporal Sundering", 'Temporal Mastery', 'Nexus of Fate',
  'Expropriate', 'Time Stretch', 'Beacon of Tomorrows', 'Walk the Aeons', 'Part the Waterveil', 'Temporal Trespass', 'Alrund\'s Epiphany',
  'Medomai the Ageless', 'Sage of Hours', 'Magistrate\'s Scepter', 'Lighthouse Chronologist', 'Final Fortune', 'Last Chance', 'Warrior\'s Oath',
  'Savor the Moment', 'Seedtime', 'Notorious Throng', 'Stitch in Time', 'Time Sieve', 'Teferi, Master of Time', 'Ral Zarek', 'Emrakul, the Promised End',
]
/** Tagged as land denial only through a planeswalker ultimate – that is not what the bracket rule means. */
const MLD_IGNORE = new Set(['ajani vengeant', 'liliana of the veil', 'liliana, dreadhorde general', 'gideon, champion of justice'])

interface ListsState {
  mld: Set<string>
  turns: Set<string>
  live: boolean
  loading: boolean
  updatedAt: number
  load: (force?: boolean) => Promise<void>
}

function readLists(): { mld: string[]; turns: string[]; at: number } | null {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(LIST_KEY) : null
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}

const cachedLists = readLists()
const norm = (names: string[]) => new Set(names.map(normName).filter((n) => !MLD_IGNORE.has(n)))

export const useBracketLists = create<ListsState>()((set, get) => ({
  mld: norm(cachedLists?.mld ?? FALLBACK_MLD),
  turns: new Set((cachedLists?.turns ?? FALLBACK_TURNS).map(normName)),
  live: !!cachedLists,
  loading: false,
  updatedAt: cachedLists?.at ?? 0,
  load: async (force = false) => {
    const s = get()
    if (s.loading) return
    if (!force && s.live && Date.now() - s.updatedAt < LIST_TTL) return
    set({ loading: true })
    try {
      const [mld, turns] = await Promise.all([allCards('otag:mass-land-denial legal:commander'), allCards('otag:extra-turn legal:commander')])
      const m = [...new Set(mld.map((c) => c.name))]
      const t = [...new Set(turns.map((c) => c.name))]
      if (!m.length || !t.length) return
      const at = Date.now()
      try {
        localStorage.setItem(LIST_KEY, JSON.stringify({ mld: m, turns: t, at }))
      } catch {
        /* storage full – memory only */
      }
      set({ mld: norm(m), turns: new Set(t.map(normName)), live: true, updatedAt: at })
    } catch {
      /* offline: keep cache / fallback */
    } finally {
      set({ loading: false })
    }
  },
}))

// ------------------------------------------------------------------ combos (EDHREC, per identity)

const COMBO_TTL = 24 * 60 * 60 * 1000
const comboMem = new Map<string, EdhrecColorCombo[]>()
const comboLoads = new Map<string, Promise<EdhrecColorCombo[]>>()

export const identityKey = (colors: string[]) => 'WUBRG'.split('').filter((c) => colors.includes(c)).join('') || 'C'

/** Already loaded combos for an identity (sync, for lists of many decks). */
export function cachedCombos(colors: string[]): EdhrecColorCombo[] | undefined {
  return comboMem.get(identityKey(colors))
}

/** Combos for every colour sub-identity of `colors` (memory → IndexedDB → EDHREC). */
export function loadCombos(colors: string[]): Promise<EdhrecColorCombo[]> {
  const key = identityKey(colors)
  const mem = comboMem.get(key)
  if (mem) return Promise.resolve(mem)
  const running = comboLoads.get(key)
  if (running) return running
  const p = (async () => {
    try {
      const hit = await idbGet<{ at: number; combos: EdhrecColorCombo[] }>(`mf-combos-v1:${key}`)
      if (hit && Date.now() - hit.at < COMBO_TTL && hit.combos.length) return hit.combos
    } catch {
      /* no IndexedDB */
    }
    const combos = await combosForIdentity(colors)
    if (combos.length) void idbSet(`mf-combos-v1:${key}`, { at: Date.now(), combos }).catch(() => undefined)
    return combos
  })()
  comboLoads.set(key, p)
  p.then(
    (c) => comboMem.set(key, c),
    () => undefined,
  ).finally(() => comboLoads.delete(key))
  return p
}

export interface DeckCombo {
  cards: string[]
  results: string[]
  /** community bracket vote ("4-5", "3", "any") */
  vote?: string
  early?: number
  count: number
  url: string
}

/** Combos whose pieces are all in the deck (commanders + main deck), two-card ones first. */
export function combosInDeck(names: Iterable<string>, combos: EdhrecColorCombo[]): DeckCombo[] {
  const have = new Set([...names].map(normName))
  const seen = new Set<string>()
  const out: DeckCombo[] = []
  for (const c of combos) {
    if (!c.cards.every((n) => have.has(normName(n)))) continue
    const key = c.cards.map(normName).sort().join('|')
    if (seen.has(key)) continue
    seen.add(key)
    out.push({ cards: c.cards, results: c.results, vote: c.bracket, early: c.early, count: c.count, url: c.url })
  }
  return out.sort((a, b) => a.cards.length - b.cards.length || b.count - a.count)
}

/** Two-card combos that a card would complete with what is already in the deck. */
export function combosCompletedBy(card: string, names: Iterable<string>, combos: EdhrecColorCombo[]): EdhrecColorCombo[] {
  const have = new Set([...names].map(normName))
  const n = normName(card)
  return combos.filter((c) => c.cards.length === 2 && c.cards.some((x) => normName(x) === n) && c.cards.every((x) => normName(x) === n || have.has(normName(x))))
}

// ------------------------------------------------------------------ estimate

export interface BracketSignals {
  gameChangers: DeckCard[]
  /** Game Changers of the category "Permanent Fast Mana" (subset of gameChangers) */
  fastMana: DeckCard[]
  landDenial: DeckCard[]
  extraTurns: DeckCard[]
  combos: DeckCombo[]
  /** false while the combo data is still loading (or failed) */
  combosChecked: boolean
}

export type ReasonKind = 'gc' | 'mld' | 'turns' | 'combo' | 'combo-late' | 'combo-harmless' | 'combo-big' | 'none'

export interface BracketReason {
  kind: ReasonKind
  /** lowest bracket this reason allows */
  min: BracketLevel
  title: string
  detail?: string
  cards?: DeckCard[]
  combos?: DeckCombo[]
}

export interface BracketEstimate {
  /** single best guess */
  bracket: BracketLevel
  /** what the cards allow: e.g. [1, 2] when nothing restricts, [4, 5] for very strong lists */
  range: [BracketLevel, BracketLevel]
  reasons: BracketReason[]
}

const isEarly = (c: DeckCombo) => c.vote === '4-5' || (c.vote == null && (c.early ?? 0) >= 0.6)

export function isTwoCard(c: DeckCombo) {
  return c.cards.length === 2
}

/** Pure: signals → estimate (see BRACKETS for the rules behind it). */
export function estimateBracket(s: BracketSignals): BracketEstimate {
  let lo = 1 as BracketLevel
  const up = (n: BracketLevel) => {
    if (n > lo) lo = n
  }
  const reasons: BracketReason[] = []
  const gc = s.gameChangers.length
  const fm = s.fastMana.length
  const fmNames = s.fastMana.map((c) => c.name).join(', ')
  if (gc > 6) {
    up(5)
    reasons.push({ kind: 'gc', min: 5, title: `${gc} Game Changer`, detail: 'Mehr als sechs sind erst in Bracket 5 erlaubt.', cards: s.gameChangers })
  } else if (fm > 3) {
    up(5)
    reasons.push({ kind: 'gc', min: 5, title: `${gc} Game Changer, ${fm}× Fast Mana`, detail: `Mehr als drei Fast-Mana-Karten der Liste (${fmNames}) sind erst in Bracket 5 erlaubt.`, cards: s.gameChangers })
  } else if (gc > 3) {
    up(4)
    reasons.push({ kind: 'gc', min: 4, title: `${gc} Game Changer`, detail: `Bis zu sechs sind in Bracket 4 erlaubt, in Bracket 3 höchstens drei.${fm ? ` Davon Fast Mana: ${fmNames} (in Bracket 4 bis zu drei).` : ''}`, cards: s.gameChangers })
  } else if (fm > 0) {
    up(4)
    reasons.push({ kind: 'gc', min: 4, title: `${gc} Game Changer, ${fm}× Fast Mana`, detail: `Fast Mana von der Game-Changer-Liste (${fmNames}) ist in Bracket 3 nicht erlaubt, in Bracket 4 bis zu drei.`, cards: s.gameChangers })
  } else if (gc > 0) {
    up(3)
    reasons.push({ kind: 'gc', min: 3, title: `${gc} Game Changer`, detail: 'Bis zu drei sind in Bracket 3 erlaubt, in Bracket 1–2 keine.', cards: s.gameChangers })
  }
  if (s.landDenial.length) {
    up(5)
    reasons.push({ kind: 'mld', min: 5, title: `${s.landDenial.length}× Massen-Landzerstörung`, detail: 'Zerstört, blockiert oder verändert viele Länder auf einmal – erst in Bracket 5.', cards: s.landDenial })
  }
  const turns = s.extraTurns.length
  if (turns >= 3) {
    up(4)
    reasons.push({ kind: 'turns', min: 4, title: `${turns} Extra-Zug-Karten`, detail: 'So viele Extra-Züge lassen sich leicht aneinanderreihen – Ketten sind erst ab Bracket 4 erlaubt.', cards: s.extraTurns })
  } else if (turns > 0) {
    reasons.push({ kind: 'turns', min: 1, title: `${turns} Extra-Zug-Karte${turns > 1 ? 'n' : ''}`, detail: 'Vereinzelt in jedem Bracket in Ordnung, solange keine Ketten entstehen.', cards: s.extraTurns })
  }
  const two = s.combos.filter(isTwoCard)
  const early = two.filter(isEarly)
  const harmless = two.filter((c) => !isEarly(c) && c.vote === 'any')
  const late = two.filter((c) => !isEarly(c) && c.vote !== 'any')
  if (early.length) {
    up(4)
    reasons.push({ kind: 'combo', min: 4, title: `${early.length} schnelle 2-Karten-Combo${early.length > 1 ? 's' : ''}`, detail: 'Kann früh gewinnen oder alles blockieren – erst ab Bracket 4 (laut EDHREC-Abstimmung eher 4–5).', combos: early })
  }
  if (late.length) {
    up(4)
    reasons.push({ kind: 'combo-late', min: 4, title: `${late.length} 2-Karten-Combo${late.length > 1 ? 's' : ''}`, detail: 'Seit Dezember 2026 auch in Bracket 3 nicht mehr erlaubt (auch nicht spät im Spiel) – erst ab Bracket 4.', combos: late })
  }
  if (harmless.length) reasons.push({ kind: 'combo-harmless', min: 1, title: `${harmless.length} harmlose Combo${harmless.length > 1 ? 's' : ''}`, detail: 'Laut EDHREC-Abstimmung in jedem Bracket in Ordnung.', combos: harmless })
  const big = s.combos.filter((c) => !isTwoCard(c))
  if (big.length) reasons.push({ kind: 'combo-big', min: 1, title: `${big.length} Combo${big.length > 1 ? 's' : ''} aus 3+ Karten`, detail: 'Zählen für die Bracket-Regeln nicht, machen das Deck aber stärker.', combos: big })

  if (lo <= 2) {
    if (!reasons.some((r) => r.min > 1)) reasons.unshift({ kind: 'none', min: 1, title: 'Keine Einschränkung gefunden', detail: 'Keine Game Changer, keine Massen-Landzerstörung, keine 2-Karten-Combos. Ob Bracket 1 oder 2 ist eher Absicht als Kartenwahl.' })
    return { bracket: 2, range: [1, 2], reasons }
  }
  // strong lists: several Game Changers + a fast combo → could be played as Bracket 5
  if (lo === 4 && gc >= 4 && early.length > 0) return { bracket: 4, range: [4, 5], reasons }
  return { bracket: lo, range: [lo, lo], reasons }
}

export function rangeLabel(e: BracketEstimate) {
  return e.range[0] === e.range[1] ? String(e.range[0]) : `${e.range[0]}–${e.range[1]}`
}

/** Unique cards (by name) of commanders + main deck. */
function deckEntries(deck: Pick<Deck, 'commanders' | 'cards'>): DeckCard[] {
  const seen = new Set<string>()
  const out: DeckCard[] = []
  for (const c of [...deck.commanders, ...deck.cards]) {
    const n = normName(c.name)
    if (seen.has(n)) continue
    seen.add(n)
    out.push(c)
  }
  return out
}

export function bracketSignals(deck: Pick<Deck, 'commanders' | 'cards'>, combos?: EdhrecColorCombo[]): BracketSignals {
  const lists = useBracketLists.getState()
  const cards = deckEntries(deck)
  const gcs = cards.filter((c) => cardStatusOf(c.name, undefined, { gameChanger: c.gameChanger, legal: c.legal }) === 'gc')
  return {
    gameChangers: gcs,
    fastMana: gcs.filter((c) => isFastManaGameChanger(c.name)),
    landDenial: cards.filter((c) => !isBasicLand(c.name) && lists.mld.has(normName(c.name))),
    extraTurns: cards.filter((c) => lists.turns.has(normName(c.name))),
    combos: combos ? combosInDeck(cards.map((c) => c.name), combos) : [],
    combosChecked: !!combos,
  }
}

// ------------------------------------------------------------------ conflicts with a target bracket

export interface BracketConflict {
  card: DeckCard
  reason: string
}

/** Cards that keep the deck out of `target` (one entry per card, strongest reason first). */
export function bracketConflicts(s: BracketSignals, target: BracketLevel, deck: Pick<Deck, 'commanders' | 'cards'>): BracketConflict[] {
  if (target >= 5) return []
  const out = new Map<string, BracketConflict>()
  const add = (c: DeckCard, reason: string) => !out.has(normName(c.name)) && out.set(normName(c.name), { card: c, reason })
  const { gcLimit: limit, fastManaLimit: fmLimit } = bracketInfo(target)
  if (s.gameChangers.length > limit)
    for (const c of s.gameChangers) add(c, limit ? `Game Changer – ${s.gameChangers.length - limit} zu viel für Bracket ${target}` : `Game Changer – in Bracket ${target} nicht erlaubt`)
  if (s.fastMana.length > fmLimit)
    for (const c of s.fastMana) add(c, fmLimit ? `Fast Mana – ${s.fastMana.length - fmLimit} zu viel für Bracket ${target}` : `Fast Mana – in Bracket ${target} nicht erlaubt`)
  for (const c of s.landDenial) add(c, 'Massen-Landzerstörung')
  if (target <= 3 && s.extraTurns.length >= 3) for (const c of s.extraTurns) add(c, 'Extra-Zug – zu viele für Ketten-Verbot')
  const byName = new Map(deckEntries(deck).map((c) => [normName(c.name), c]))
  for (const combo of s.combos.filter(isTwoCard)) {
    // two-card combos are out in Brackets 1–3 (only the ones EDHREC voted harmless stay)
    const blocked = target <= 3 && combo.vote !== 'any'
    if (!blocked) continue
    // the non-commander piece is the one you can cut
    const pieces = combo.cards.map((n) => byName.get(normName(n))).filter((c): c is DeckCard => !!c)
    const cuttable = pieces.filter((p) => !deck.commanders.some((cm) => cm.name === p.name))
    for (const c of cuttable.length ? cuttable : pieces) add(c, `Combo: ${combo.cards.join(' + ')}`)
  }
  return [...out.values()]
}

// ------------------------------------------------------------------ hooks

/** Combo data for the deck's colour identity – `load: false` only reads what is already cached. */
export function useIdentityCombos(colors: string[], load = true): { combos?: EdhrecColorCombo[]; loading: boolean; failed: boolean } {
  const key = identityKey(colors)
  const [state, setState] = useState<{ key: string; combos?: EdhrecColorCombo[]; failed: boolean }>(() => ({ key, combos: comboMem.get(key), failed: false }))
  useEffect(() => {
    const mem = comboMem.get(key)
    if (mem) return setState({ key, combos: mem, failed: false })
    setState({ key, combos: undefined, failed: false })
    if (!load) return
    let alive = true
    loadCombos(colors).then(
      (combos) => alive && setState({ key, combos, failed: false }),
      () => alive && setState({ key, combos: undefined, failed: true }),
    )
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, load])
  const current = state.key === key ? state : { combos: comboMem.get(key), failed: false }
  return { combos: current.combos, loading: load && !current.combos && !current.failed, failed: current.failed }
}

/**
 * Estimate for a deck (re-computed when cards or lists change).
 * `loadCombos: false` (deck tiles) only uses combo data that another view already loaded.
 */
export function useDeckBracket(deck: Deck, opts: { loadCombos?: boolean } = {}) {
  const listsAt = useBracketLists((s) => s.updatedAt)
  const gcAt = useCardStatus((s) => s.updatedAt)
  useEffect(() => {
    void useBracketLists.getState().load()
  }, [])
  const ci = deckColorIdentity(deck)
  const hasCommander = deck.commanders.length > 0
  const combo = useIdentityCombos(ci, (opts.loadCombos ?? true) && hasCommander)
  const signals = useMemo(
    () => bracketSignals(deck, hasCommander ? combo.combos : undefined),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [deck.commanders, deck.cards, combo.combos, listsAt, gcAt, hasCommander],
  )
  const estimate = useMemo(() => estimateBracket(signals), [signals])
  const target = deck.bracket
  const conflicts = useMemo(() => (target ? bracketConflicts(signals, target, deck) : []), [signals, target, deck])
  return { signals, estimate, target, conflicts, allCombos: combo.combos, combosLoading: combo.loading, combosFailed: combo.failed }
}

/** The bracket a deck is played at: the owner's choice, else the estimate. */
export function effectiveBracket(deck: Deck, estimate: BracketEstimate): BracketLevel {
  return deck.bracket ?? estimate.bracket
}
