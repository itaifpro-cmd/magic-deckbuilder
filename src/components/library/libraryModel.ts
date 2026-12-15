/**
 * Card library: categories, Scryfall function tags, grouping/sorting/filtering of card lists.
 * Pure helpers (no React) – used by CardLibrary and covered by unit tests.
 */
import { COLORS, isCommanderEligible, priceEur, priceUsd, type Color, type ScryfallCard } from '@/lib/scryfall'
import { DEFAULT_SEARCH_FIELDS, looksLikeSyntax, type SearchField, type SearchFilters } from '@/lib/searchQuery'
import { primaryType, TYPE_ORDER } from '@/components/deck/grouping'

export type LibCategory = 'all' | 'top' | 'gamechangers' | 'mana' | 'lands' | 'combos' | 'salt' | 'banned' | 'companions' | 'tags' | 'new'
export type LibGroup = 'type' | 'cmc' | 'color' | 'rarity' | 'list' | 'none'
export type LibSort = 'rank' | 'name' | 'cmc' | 'price' | 'inclusion' | 'decks' | 'salt' | 'color'
export type Period = 'week' | 'month' | 'year'

export interface CategoryDef {
  key: LibCategory
  label: string
  hint: string
  /** where the cards come from */
  source: 'scryfall' | 'edhrec' | 'special'
  defaultGroup: LibGroup
  defaultSort?: LibSort
}

export const CATEGORIES: CategoryDef[] = [
  { key: 'all', label: 'Alle Karten', hint: 'Alle Commander-Karten, nach Beliebtheit – mit allen Filtern.', source: 'scryfall', defaultGroup: 'type' },
  { key: 'top', label: 'Top-Karten', hint: 'Die meistgespielten Karten auf EDHREC – in deinen Farben, wenn du welche wählst.', source: 'edhrec', defaultGroup: 'type' },
  { key: 'gamechangers', label: 'Game Changer', hint: 'Die offizielle Game-Changer-Liste: keine in Bracket 1–2, max. 3 in Bracket 3 (ohne Fast Mana), max. 6 in Bracket 4.', source: 'scryfall', defaultGroup: 'type' },
  { key: 'mana', label: 'Mana & Ramp', hint: 'Mana-Rocks, Mana-Kreaturen, Land-Ramp, Rituale und Kostensenker.', source: 'scryfall', defaultGroup: 'none' },
  { key: 'lands', label: 'Länder', hint: 'Die Landbasis: Wähle Farben für Fetch-, Shock-, Check-Länder & Co. deiner Farbkombination.', source: 'edhrec', defaultGroup: 'list' },
  { key: 'combos', label: 'Combos', hint: 'Die meistgespielten Combos einer Farbidentität auf EDHREC.', source: 'special', defaultGroup: 'none' },
  { key: 'salt', label: 'Salzigste', hint: 'Karten, die Mitspieler am meisten nerven (EDHREC-Salt-Umfrage, 0–4).', source: 'edhrec', defaultGroup: 'none', defaultSort: 'salt' },
  { key: 'banned', label: 'Gebannt', hint: 'Im Commander-Format verbotene Karten, nach Bann-Datum.', source: 'edhrec', defaultGroup: 'list' },
  { key: 'companions', label: 'Companions', hint: 'Gefährten, die als Companion neben dem Commander gespielt werden.', source: 'edhrec', defaultGroup: 'none', defaultSort: 'decks' },
  { key: 'tags', label: 'Tags & Themen', hint: 'Funktionen (Ramp, Removal …), Deck-Themen und Kreaturentypen durchsuchen.', source: 'special', defaultGroup: 'type' },
  { key: 'new', label: 'Neu', hint: 'Neue Karten der letzten Monate – Reprints ausgeblendet.', source: 'scryfall', defaultGroup: 'type' },
]

export function categoryDef(key: string | null | undefined): CategoryDef {
  return CATEGORIES.find((c) => c.key === key) ?? CATEGORIES[0]
}

export const GROUP_LABELS: Record<LibGroup, string> = { type: 'Typ', cmc: 'Manawert', color: 'Farbe', rarity: 'Seltenheit', list: 'Kategorie', none: 'Keine' }

export const LIB_SORT_LABELS: Record<LibSort, string> = {
  rank: 'Beliebtheit',
  name: 'Name',
  cmc: 'Manawert',
  price: 'Preis',
  inclusion: 'Inklusion',
  decks: 'Anzahl Decks',
  salt: 'Salz',
  color: 'Farbe',
}
/** natural direction of a sort key (what "absteigend/aufsteigend" starts with) */
export const LIB_SORT_DIR: Record<LibSort, 'asc' | 'desc'> = { rank: 'asc', name: 'asc', cmc: 'asc', price: 'desc', inclusion: 'desc', decks: 'desc', salt: 'desc', color: 'asc' }

export const PERIODS: { value: Period; label: string }[] = [
  { value: 'week', label: 'Woche' },
  { value: 'month', label: 'Monat' },
  { value: 'year', label: '2 Jahre' },
]

export const MANA_KINDS: { key: string; label: string; q: string }[] = [
  { key: 'rocks', label: 'Mana-Rocks', q: 'otag:mana-rock' },
  { key: 'dorks', label: 'Mana-Kreaturen', q: 'otag:mana-dork' },
  { key: 'land', label: 'Land-Ramp', q: 'otag:land-ramp' },
  { key: 'rituals', label: 'Rituale', q: 'otag:ritual' },
  { key: 'reducers', label: 'Kostensenker', q: 'otag:cost-reducer' },
]

/** Scryfall Tagger "oracle tags" (all verified to exist) with German labels. */
export const FUNCTION_TAGS: { tag: string; label: string; group: string }[] = [
  { tag: 'ramp', label: 'Ramp', group: 'Mana' },
  { tag: 'mana-rock', label: 'Mana-Rocks', group: 'Mana' },
  { tag: 'mana-dork', label: 'Mana-Kreaturen', group: 'Mana' },
  { tag: 'land-ramp', label: 'Land-Ramp', group: 'Mana' },
  { tag: 'ritual', label: 'Rituale', group: 'Mana' },
  { tag: 'cost-reducer', label: 'Kostensenker', group: 'Mana' },
  { tag: 'untapper', label: 'Enttapper', group: 'Mana' },
  { tag: 'mana-sink', label: 'Mana-Sinks', group: 'Mana' },
  { tag: 'draw', label: 'Kartenziehen', group: 'Karten' },
  { tag: 'repeatable-draw', label: 'Wiederholtes Ziehen', group: 'Karten' },
  { tag: 'card-advantage', label: 'Kartenvorteil', group: 'Karten' },
  { tag: 'loot', label: 'Looten', group: 'Karten' },
  { tag: 'scry', label: 'Scry', group: 'Karten' },
  { tag: 'tutor', label: 'Tutoren', group: 'Karten' },
  { tag: 'wheel', label: 'Wheels', group: 'Karten' },
  { tag: 'removal', label: 'Removal', group: 'Interaktion' },
  { tag: 'spot-removal', label: 'Gezieltes Removal', group: 'Interaktion' },
  { tag: 'creature-removal', label: 'Kreaturen-Removal', group: 'Interaktion' },
  { tag: 'artifact-removal', label: 'Artefakt-Removal', group: 'Interaktion' },
  { tag: 'enchantment-removal', label: 'Verzauberungs-Removal', group: 'Interaktion' },
  { tag: 'board-wipe', label: 'Brettlöscher', group: 'Interaktion' },
  { tag: 'edict', label: 'Edikte', group: 'Interaktion' },
  { tag: 'counterspell', label: 'Counterspells', group: 'Interaktion' },
  { tag: 'graveyard-hate', label: 'Friedhofs-Hate', group: 'Interaktion' },
  { tag: 'hand-disruption', label: 'Handstörung', group: 'Interaktion' },
  { tag: 'discard', label: 'Abwerfen', group: 'Interaktion' },
  { tag: 'theft', label: 'Diebstahl', group: 'Interaktion' },
  { tag: 'fog', label: 'Nebel', group: 'Interaktion' },
  { tag: 'mass-land-denial', label: 'Massen-Landzerstörung', group: 'Interaktion' },
  { tag: 'recursion', label: 'Rückholung', group: 'Friedhof' },
  { tag: 'reanimate', label: 'Reanimation', group: 'Friedhof' },
  { tag: 'self-mill', label: 'Self-Mill', group: 'Friedhof' },
  { tag: 'mill', label: 'Mill', group: 'Friedhof' },
  { tag: 'sacrifice-outlet', label: 'Opferstellen', group: 'Synergie' },
  { tag: 'death-trigger', label: 'Todes-Trigger', group: 'Synergie' },
  { tag: 'blink', label: 'Blink', group: 'Synergie' },
  { tag: 'copy', label: 'Kopieren', group: 'Synergie' },
  { tag: 'clone', label: 'Klone', group: 'Synergie' },
  { tag: 'landfall', label: 'Landfall', group: 'Synergie' },
  { tag: 'lifegain', label: 'Lebensgewinn', group: 'Synergie' },
  { tag: 'typal', label: 'Typal', group: 'Synergie' },
  { tag: 'extra-turn', label: 'Extrazüge', group: 'Kampf & Sieg' },
  { tag: 'burn', label: 'Direktschaden', group: 'Kampf & Sieg' },
  { tag: 'anthem', label: 'Anthems', group: 'Kampf & Sieg' },
  { tag: 'evasion', label: 'Ausweichfähigkeit', group: 'Kampf & Sieg' },
  { tag: 'combat-trick', label: 'Kampftricks', group: 'Kampf & Sieg' },
  { tag: 'gives-haste', label: 'Gibt Eile', group: 'Kampf & Sieg' },
  { tag: 'gives-flying', label: 'Gibt Flugfähigkeit', group: 'Kampf & Sieg' },
  { tag: 'gives-hexproof', label: 'Gibt Fluchsicher', group: 'Schutz' },
  { tag: 'gives-indestructible', label: 'Gibt Unzerstörbar', group: 'Schutz' },
  { tag: 'protects-permanent', label: 'Schützt bleibende Karten', group: 'Schutz' },
]

/** "Elves" → is "Elf" a creature type? (EDHREC typal themes are plural) */
export function typalSingular(name: string, creatureTypes: Set<string>): string | undefined {
  const n = name.trim()
  const irregular: Record<string, string> = { Mice: 'Mouse', Octopuses: 'Octopus', Fungi: 'Fungus', Allies: 'Ally', Dwarves: 'Dwarf', Elves: 'Elf', Wolves: 'Wolf', Werewolves: 'Werewolf' }
  const cands = [irregular[n], n]
  if (n.endsWith('ves')) cands.push(n.slice(0, -3) + 'f', n.slice(0, -3) + 'fe')
  if (n.endsWith('ies')) cands.push(n.slice(0, -3) + 'y', n.slice(0, -1))
  if (n.endsWith('es')) cands.push(n.slice(0, -2))
  if (n.endsWith('s')) cands.push(n.slice(0, -1))
  return cands.find((c) => c && creatureTypes.has(c))
}

// ------------------------------------------------------------------ list items

export interface LibItem {
  card: ScryfallCard
  /** EDHREC lists the card appears in (German header) – first one is its "home" */
  lists: string[]
  /** popularity rank (0 = most played) */
  rank: number
  /** position on the EDHREC page (keeps EDHREC's list order, e.g. ban dates, land cycles) */
  pos?: number
  numDecks?: number
  inclusion?: number
  salt?: number
}

export interface LibGroupOut {
  key: string
  label: string
  items: LibItem[]
}

function cardColors(c: ScryfallCard): Color[] {
  return (c.colors ?? c.card_faces?.[0]?.colors ?? []) as Color[]
}

const COLOR_LABEL: Record<string, string> = { W: 'Weiß', U: 'Blau', B: 'Schwarz', R: 'Rot', G: 'Grün' }
export const COLOR_GROUP_ORDER = ['Weiß', 'Blau', 'Schwarz', 'Rot', 'Grün', 'Mehrfarbig', 'Farblos', 'Länder']
export const RARITY_ORDER = ['Mythic', 'Rare', 'Uncommon', 'Common', 'Sonstige']

function isLand(c: ScryfallCard) {
  return primaryType(c.type_line) === 'Länder'
}

export function groupKeyOf(c: ScryfallCard, mode: Exclude<LibGroup, 'list' | 'none'>): string {
  switch (mode) {
    case 'type':
      return primaryType(c.type_line)
    case 'cmc':
      if (isLand(c)) return 'Länder'
      return c.cmc >= 7 ? 'Manawert 7+' : `Manawert ${Math.floor(c.cmc)}`
    case 'color': {
      if (isLand(c)) return 'Länder'
      const cols = cardColors(c)
      if (!cols.length) return 'Farblos'
      if (cols.length > 1) return 'Mehrfarbig'
      return COLOR_LABEL[cols[0]] ?? 'Farblos'
    }
    case 'rarity':
      return { mythic: 'Mythic', rare: 'Rare', uncommon: 'Uncommon', common: 'Common' }[c.rarity as string] ?? 'Sonstige'
  }
}

function orderOf(mode: LibGroup): string[] {
  if (mode === 'type') return [...TYPE_ORDER]
  if (mode === 'cmc') return [...[0, 1, 2, 3, 4, 5, 6].map((n) => `Manawert ${n}`), 'Manawert 7+', 'Länder']
  if (mode === 'color') return COLOR_GROUP_ORDER
  if (mode === 'rarity') return RARITY_ORDER
  return []
}

/** Group (already sorted) items. 'list' puts a card into every EDHREC list it appears in, in list order. */
export function groupItems(items: LibItem[], mode: LibGroup): LibGroupOut[] {
  if (mode === 'none') return items.length ? [{ key: 'all', label: '', items }] : []
  const map = new Map<string, LibItem[]>()
  if (mode === 'list') {
    for (const it of items)
      for (const l of it.lists.length ? it.lists : ['Sonstige']) {
        const arr = map.get(l) ?? []
        arr.push(it)
        map.set(l, arr)
      }
    // list order = order of first appearance on the EDHREC page
    const first = new Map<string, number>()
    for (const it of [...items].sort((a, b) => (a.pos ?? a.rank) - (b.pos ?? b.rank))) for (const l of it.lists) if (!first.has(l)) first.set(l, first.size)
    return [...map.entries()].sort((a, b) => (first.get(a[0]) ?? 999) - (first.get(b[0]) ?? 999)).map(([k, v]) => ({ key: k, label: k, items: v }))
  }
  for (const it of items) {
    const k = groupKeyOf(it.card, mode)
    const arr = map.get(k) ?? []
    arr.push(it)
    map.set(k, arr)
  }
  const order = orderOf(mode)
  return [...map.entries()]
    .sort((a, b) => (order.indexOf(a[0]) + 1 || 999) - (order.indexOf(b[0]) + 1 || 999))
    .map(([k, v]) => ({ key: k, label: k, items: v }))
}

function colorRank(c: ScryfallCard): number {
  const cols = cardColors(c)
  if (isLand(c)) return 20
  if (!cols.length) return 10
  if (cols.length > 1) return 6 + cols.length / 10
  return COLORS.indexOf(cols[0])
}

function price(c: ScryfallCard): number {
  return priceEur(c) ?? priceUsd(c) ?? 0
}

export function sortItems(items: LibItem[], sort: LibSort, dir: 'asc' | 'desc'): LibItem[] {
  const byRank = (a: LibItem, b: LibItem) => a.rank - b.rank
  const cmp: Record<LibSort, (a: LibItem, b: LibItem) => number> = {
    rank: byRank,
    name: (a, b) => a.card.name.localeCompare(b.card.name),
    cmc: (a, b) => a.card.cmc - b.card.cmc || byRank(a, b),
    price: (a, b) => price(a.card) - price(b.card) || byRank(a, b),
    inclusion: (a, b) => (a.inclusion ?? -1) - (b.inclusion ?? -1) || (a.numDecks ?? 0) - (b.numDecks ?? 0),
    decks: (a, b) => (a.numDecks ?? 0) - (b.numDecks ?? 0) || -byRank(a, b),
    salt: (a, b) => (a.salt ?? 0) - (b.salt ?? 0) || -byRank(a, b),
    color: (a, b) => colorRank(a.card) - colorRank(b.card) || a.card.name.localeCompare(b.card.name),
  }
  const f = dir === 'asc' ? 1 : -1
  return [...items].sort((a, b) => f * cmp[sort](a, b))
}

// ------------------------------------------------------------------ client-side filters (EDHREC lists)

function words(text: string): string[] {
  const out: string[] = []
  const re = /"([^"]+)"|(\S+)/g
  let m: RegExpExecArray | null
  while ((m = re.exec(text))) out.push((m[1] ?? m[2]).toLowerCase())
  return out
}

function oracleOf(c: ScryfallCard): string {
  return [c.oracle_text ?? '', ...(c.card_faces ?? []).map((f) => f.oracle_text ?? '')].join('\n')
}

/** Filters that can only be answered by Scryfall (ignored for EDHREC lists). */
export function serverOnlyFilters(f: SearchFilters): string[] {
  const out: string[] = []
  if (f.sets.length) out.push('Set')
  if (f.franchise) out.push('Franchise')
  if (f.text.trim() && looksLikeSyntax(f.text)) out.push('Scryfall-Syntax')
  return out
}

/** Applies the search filters to an already loaded card (EDHREC lists are filtered in the browser). */
export function matchesFilters(c: ScryfallCard, f: SearchFilters, fields: SearchField[] = DEFAULT_SEARCH_FIELDS): boolean {
  const text = f.text.trim()
  if (text && !looksLikeSyntax(text)) {
    const use = new Set(fields.length ? fields : DEFAULT_SEARCH_FIELDS)
    const hay = [
      use.has('name') && `${c.name}\n${c.printed_name ?? ''}\n${c.flavor_name ?? ''}`,
      use.has('type') && c.type_line,
      use.has('text') && oracleOf(c),
      use.has('keywords') && (c.keywords ?? []).join(' '),
      use.has('flavor') && (c.flavor_text ?? c.card_faces?.map((x) => x.flavor_text ?? '').join('\n') ?? ''),
      use.has('artist') && (c.artist ?? ''),
    ]
      .filter(Boolean)
      .join('\n')
      .toLowerCase()
    if (!words(text).every((w) => hay.includes(w))) return false
  }
  const cols = cardColors(c)
  if (f.colorless && !f.colors.length && cols.length) return false
  if (f.colors.length) {
    if (f.colorMode === 'include' && !f.colors.every((x) => cols.includes(x))) return false
    if (f.colorMode === 'exact' && (cols.length !== f.colors.length || !f.colors.every((x) => cols.includes(x)))) return false
    if (f.colorMode === 'atMost' && !cols.every((x) => f.colors.includes(x))) return false
  }
  if (f.identity && !(c.color_identity ?? []).every((x) => f.identity!.includes(x))) return false
  if (f.mv.length && !f.mv.some((v) => (v >= 7 ? c.cmc >= 7 : c.cmc === v))) return false
  const tl = (c.type_line ?? '').toLowerCase()
  if (f.types.length && !f.types.some((t) => tl.includes(t))) return false
  if (f.subtype.trim() && !tl.includes(f.subtype.trim().toLowerCase())) return false
  if (f.rarities.length && !f.rarities.includes(c.rarity)) return false
  if (f.keywords.length) {
    const kw = (c.keywords ?? []).map((k) => k.toLowerCase())
    const o = oracleOf(c).toLowerCase()
    if (!f.keywords.every((k) => kw.includes(k.toLowerCase()) || o.includes(k.toLowerCase()))) return false
  }
  if (f.commanderLegal && c.legalities?.commander !== 'legal') return false
  if (f.isCommander && !isCommanderEligible(c)) return false
  if (f.gameChanger && !c.game_changer) return false
  const pMin = parseFloat(f.priceMin.replace(',', '.'))
  const pMax = parseFloat(f.priceMax.replace(',', '.'))
  if (!Number.isNaN(pMin) || !Number.isNaN(pMax)) {
    const p = priceEur(c)
    if (p == null) return false
    if (!Number.isNaN(pMin) && p < pMin) return false
    if (!Number.isNaN(pMax) && p > pMax) return false
  }
  if (f.artist.trim() && !(c.artist ?? '').toLowerCase().includes(f.artist.trim().toLowerCase())) return false
  return true
}

// ------------------------------------------------------------------ Scryfall group sections

const NOT = (...t: string[]) => t.map((x) => `-t:${x}`).join(' ')

/** One Scryfall query per group, mirroring `groupKeyOf` (for result sets too big to load at once). */
export const SCRYFALL_SECTIONS: Record<Exclude<LibGroup, 'list' | 'none'>, { key: string; q: string }[]> = {
  type: [
    { key: 'Kreaturen', q: 't:creature' },
    { key: 'Planeswalker', q: `t:planeswalker ${NOT('creature', 'land')}` },
    { key: 'Spontanzauber', q: `t:instant ${NOT('creature', 'planeswalker', 'battle', 'land')}` },
    { key: 'Hexereien', q: `t:sorcery ${NOT('instant', 'creature', 'planeswalker', 'battle', 'land')}` },
    { key: 'Artefakte', q: `t:artifact ${NOT('creature', 'planeswalker', 'battle', 'instant', 'sorcery', 'land')}` },
    { key: 'Verzauberungen', q: `t:enchantment ${NOT('artifact', 'creature', 'planeswalker', 'battle', 'instant', 'sorcery', 'land')}` },
    { key: 'Schlachten', q: `t:battle ${NOT('creature', 'planeswalker', 'land')}` },
    { key: 'Länder', q: 't:land -t:creature' },
  ],
  cmc: [
    ...[0, 1, 2, 3, 4, 5, 6].map((n) => ({ key: `Manawert ${n}`, q: `mv=${n} -t:land` })),
    { key: 'Manawert 7+', q: 'mv>=7 -t:land' },
    { key: 'Länder', q: 't:land' },
  ],
  color: [
    { key: 'Weiß', q: 'c=w -t:land' },
    { key: 'Blau', q: 'c=u -t:land' },
    { key: 'Schwarz', q: 'c=b -t:land' },
    { key: 'Rot', q: 'c=r -t:land' },
    { key: 'Grün', q: 'c=g -t:land' },
    { key: 'Mehrfarbig', q: 'c:m -t:land' },
    { key: 'Farblos', q: 'c=c -t:land' },
    { key: 'Länder', q: 't:land' },
  ],
  rarity: [
    { key: 'Mythic', q: 'r:mythic' },
    { key: 'Rare', q: 'r:rare' },
    { key: 'Uncommon', q: 'r:uncommon' },
    { key: 'Common', q: 'r:common' },
  ],
}

/** ISO date `days` ago (for "new cards"). */
export function daysAgo(days: number, now = new Date()): string {
  const d = new Date(now.getTime() - days * 864e5)
  return d.toISOString().slice(0, 10)
}

const MONTHS_DE: Record<string, string> = { January: 'Januar', February: 'Februar', March: 'März', May: 'Mai', June: 'Juni', July: 'Juli', October: 'Oktober', December: 'Dezember' }
/** "June 2020 Power 9" → "Juni 2020 Power 9" */
export function germanMonths(s: string): string {
  return s.replace(/\b(January|February|March|May|June|July|October|December)\b/g, (m) => MONTHS_DE[m] ?? m)
}
