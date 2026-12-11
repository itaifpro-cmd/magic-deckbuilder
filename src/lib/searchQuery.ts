/**
 * Card search model → Scryfall query string.
 * Free text searches name, rules text, type line and keywords at once (Dreamborn-style),
 * text that already contains Scryfall syntax is passed through untouched.
 */
import { COLORS, type Color, type SearchOptions } from './scryfall'
import { getFranchise, franchiseQuery } from './franchises'

export type ColorMode = 'include' | 'exact' | 'atMost'
/** Scryfall orders, plus 'decks' = commanders by EDHREC deck count (sorted here, see CardSearch) */
export type SortKey = NonNullable<SearchOptions['order']> | 'decks'

export interface SearchFilters {
  text: string
  colors: Color[]
  colorless: boolean
  colorMode: ColorMode
  /** restrict to this colour identity (id<=…) – e.g. the deck's commander */
  identity: Color[] | null
  mv: number[] // 0..7 (7 = 7+)
  types: string[]
  subtype: string
  rarities: string[]
  sets: string[]
  franchise: string
  keywords: string[]
  commanderLegal: boolean
  isCommander: boolean
  gameChanger: boolean
  priceMin: string
  priceMax: string
  artist: string
  unique: 'cards' | 'art' | 'prints'
  order: SortKey
  dir: 'auto' | 'asc' | 'desc'
}

export function defaultFilters(): SearchFilters {
  return {
    text: '',
    colors: [],
    colorless: false,
    colorMode: 'include',
    identity: null,
    mv: [],
    types: [],
    subtype: '',
    rarities: [],
    sets: [],
    franchise: '',
    keywords: [],
    commanderLegal: false,
    isCommander: false,
    gameChanger: false,
    priceMin: '',
    priceMax: '',
    artist: '',
    unique: 'cards',
    order: 'edhrec',
    dir: 'auto',
  }
}

export const TYPE_OPTIONS: { value: string; label: string }[] = [
  { value: 'creature', label: 'Kreatur' },
  { value: 'instant', label: 'Spontanzauber' },
  { value: 'sorcery', label: 'Hexerei' },
  { value: 'artifact', label: 'Artefakt' },
  { value: 'enchantment', label: 'Verzauberung' },
  { value: 'planeswalker', label: 'Planeswalker' },
  { value: 'land', label: 'Land' },
  { value: 'battle', label: 'Schlacht' },
  { value: 'legendary', label: 'Legendär' },
]

export const RARITY_OPTIONS: { value: string; label: string }[] = [
  { value: 'common', label: 'Common' },
  { value: 'uncommon', label: 'Uncommon' },
  { value: 'rare', label: 'Rare' },
  { value: 'mythic', label: 'Mythic' },
]

export const KEYWORD_OPTIONS = [
  'Flying', 'Trample', 'Haste', 'Deathtouch', 'Lifelink', 'Vigilance', 'First strike', 'Double strike', 'Menace', 'Reach',
  'Flash', 'Hexproof', 'Ward', 'Indestructible', 'Defender', 'Cycling', 'Landfall', 'Convoke', 'Cascade', 'Equip',
  'Proliferate', 'Scry', 'Surveil', 'Mill', 'Investigate', 'Treasure', 'Food', 'Kicker', 'Flashback', 'Partner',
]

export const SORT_OPTIONS: { value: SortKey; label: string }[] = [
  { value: 'edhrec', label: 'Beliebtheit (EDHREC)' },
  { value: 'decks', label: 'Meiste Decks (Commander)' },
  { value: 'name', label: 'Name' },
  { value: 'cmc', label: 'Manawert' },
  { value: 'color', label: 'Farbe' },
  { value: 'eur', label: 'Preis (€)' },
  { value: 'usd', label: 'Preis ($)' },
  { value: 'released', label: 'Erscheinungsdatum' },
  { value: 'set', label: 'Set' },
  { value: 'rarity', label: 'Seltenheit' },
  { value: 'power', label: 'Stärke' },
  { value: 'toughness', label: 'Widerstand' },
  { value: 'artist', label: 'Illustrator' },
]

/** The order to ask Scryfall for ('decks' is sorted locally, starting from the EDHREC ranking). */
export function scryfallOrder(order: SortKey): NonNullable<SearchOptions['order']> {
  return order === 'decks' ? 'edhrec' : order
}

/** Does the text already use Scryfall syntax (operators, keys, boolean groups)? */
export function looksLikeSyntax(text: string): boolean {
  return /(^|\s)-?[a-z]+[:=<>!]|^!|\(|\)|\s(or|OR)\s|^\/.+\/$/.test(text.trim())
}

function quote(s: string) {
  return `"${s.replace(/"/g, '')}"`
}

/** Which parts of a card the free text searches ("Suchen in"). */
export type SearchField = 'name' | 'text' | 'type' | 'keywords' | 'flavor' | 'artist'
export const SEARCH_FIELDS: { value: SearchField; label: string; prefix: string }[] = [
  { value: 'name', label: 'Name', prefix: '' },
  { value: 'text', label: 'Regeltext', prefix: 'o' },
  { value: 'type', label: 'Typzeile', prefix: 't' },
  { value: 'keywords', label: 'Schlüsselwörter', prefix: 'kw' },
  { value: 'flavor', label: 'Flavortext', prefix: 'ft' },
  { value: 'artist', label: 'Illustrator', prefix: 'a' },
]
export const DEFAULT_SEARCH_FIELDS: SearchField[] = ['name', 'text', 'type', 'keywords']

function clause(q: string, fields: SearchField[]) {
  const parts = SEARCH_FIELDS.filter((f) => fields.includes(f.value)).map((f) => (f.prefix ? `${f.prefix}:${q}` : q))
  return parts.length === 1 ? parts[0] : `(${parts.join(' or ')})`
}

/** Free text → query across the chosen fields (default: name, oracle text, type line and keywords). */
export function fullTextQuery(text: string, fields: SearchField[] = DEFAULT_SEARCH_FIELDS): string {
  const t = text.trim()
  if (!t) return ''
  if (looksLikeSyntax(t)) return t
  const use = fields.length ? fields : DEFAULT_SEARCH_FIELDS
  // "quoted phrases" stay together, other words are ANDed – each word may hit any chosen field.
  const parts: string[] = []
  const re = /"([^"]+)"|(\S+)/g
  let m: RegExpExecArray | null
  while ((m = re.exec(t))) parts.push(m[1] ?? m[2])
  const terms = parts.map((p) => clause(quote(p), use))
  // a multi-word input without quotes: try the whole phrase as well as all words
  if (parts.length > 1 && !t.includes('"')) {
    const whole = clause(quote(t), use)
    return `((${terms.join(' ')}) or ${whole.startsWith('(') ? whole.slice(1, -1) : whole})`
  }
  return terms.join(' ')
}

export function buildQuery(f: SearchFilters, fields: SearchField[] = DEFAULT_SEARCH_FIELDS): string {
  const q: string[] = []
  const text = fullTextQuery(f.text, fields)
  if (text) q.push(text)

  const cols = COLORS.filter((c) => f.colors.includes(c)).join('').toLowerCase()
  if (f.colorless && !cols) q.push('c=c')
  else if (cols) {
    const op = f.colorMode === 'exact' ? '=' : f.colorMode === 'atMost' ? '<=' : '>='
    q.push(`c${op}${cols}`)
    if (f.colorless && f.colorMode === 'atMost') {
      /* colourless already included by <= */
    }
  }
  if (f.identity) {
    const id = COLORS.filter((c) => f.identity!.includes(c)).join('').toLowerCase()
    q.push(`id<=${id || 'c'}`)
  }
  if (f.mv.length) {
    const parts = f.mv.map((v) => (v >= 7 ? 'mv>=7' : `mv=${v}`))
    q.push(parts.length === 1 ? parts[0] : `(${parts.join(' or ')})`)
  }
  if (f.types.length) {
    const parts = f.types.map((t) => `t:${t}`)
    q.push(parts.length === 1 ? parts[0] : `(${parts.join(' or ')})`)
  }
  if (f.subtype.trim()) q.push(`t:${quote(f.subtype.trim())}`)
  if (f.rarities.length) {
    const parts = f.rarities.map((r) => `r:${r}`)
    q.push(parts.length === 1 ? parts[0] : `(${parts.join(' or ')})`)
  }
  if (f.sets.length) {
    const parts = f.sets.map((s) => `e:${s}`)
    q.push(parts.length === 1 ? parts[0] : `(${parts.join(' or ')})`)
  }
  if (f.franchise) {
    const fr = getFranchise(f.franchise)
    if (fr) q.push(franchiseQuery(fr))
  }
  for (const k of f.keywords) q.push(`(kw:${quote(k)} or o:${quote(k)})`)
  if (f.commanderLegal) q.push('legal:commander')
  if (f.isCommander || f.order === 'decks') q.push('is:commander')
  if (f.gameChanger) q.push('is:gamechanger')
  const pMin = parseFloat(f.priceMin.replace(',', '.'))
  const pMax = parseFloat(f.priceMax.replace(',', '.'))
  if (!Number.isNaN(pMin)) q.push(`eur>=${pMin}`)
  if (!Number.isNaN(pMax)) q.push(`eur<=${pMax}`)
  if (f.artist.trim()) q.push(`a:${quote(f.artist.trim())}`)
  if (!q.length) return ''
  // paper cards only, unless the user typed syntax that says otherwise
  if (!/game:|is:digital/.test(f.text)) q.push('game:paper')
  return q.join(' ')
}

/** Number of active filters (without text, sorting and display options). */
export function countActiveFilters(f: SearchFilters): number {
  let n = 0
  if (f.colors.length || f.colorless) n++
  if (f.identity) n++
  if (f.mv.length) n++
  if (f.types.length) n++
  if (f.subtype.trim()) n++
  if (f.rarities.length) n++
  if (f.sets.length) n++
  if (f.franchise) n++
  if (f.keywords.length) n++
  if (f.commanderLegal) n++
  if (f.isCommander) n++
  if (f.gameChanger) n++
  if (f.priceMin || f.priceMax) n++
  if (f.artist.trim()) n++
  return n
}

/** Compact URL serialisation (only non-default fields). */
export function filtersToParam(f: SearchFilters): string {
  const d = defaultFilters() as unknown as Record<string, unknown>
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(f)) {
    if (JSON.stringify(v) !== JSON.stringify(d[k])) out[k] = v
  }
  return Object.keys(out).length ? JSON.stringify(out) : ''
}

export function filtersFromParam(s: string | null): Partial<SearchFilters> {
  if (!s) return {}
  try {
    const v = JSON.parse(s)
    return typeof v === 'object' && v ? (v as Partial<SearchFilters>) : {}
  } catch {
    return {}
  }
}

/** Link to the /cards page with the given filters pre-set, e.g. cardsUrl({ franchise: 'avatar' }). */
export function cardsUrl(patch: Partial<SearchFilters>): string {
  const s = filtersToParam({ ...defaultFilters(), ...patch })
  return s ? `/cards?s=${encodeURIComponent(s)}` : '/cards'
}
