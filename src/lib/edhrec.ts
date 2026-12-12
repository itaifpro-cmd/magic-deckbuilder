/**
 * EDHREC JSON endpoints (json.edhrec.com sends `Access-Control-Allow-Origin: *`).
 * Used for: popular commanders, average decklists (incl. themes + budget), card recommendations.
 */
const BASE = 'https://json.edhrec.com/pages'

export function edhrecSlug(name: string): string {
  return name
    .split(' // ')[0]
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[',.!?:"()]/g, '')
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

export interface EdhrecCardView {
  id?: string
  name: string
  sanitized: string
  url?: string
  synergy?: number
  inclusion?: number
  num_decks?: number
  potential_decks?: number
  label?: string
  rank?: number
}

export interface EdhrecCardList {
  header: string
  tag: string
  cardviews: EdhrecCardView[]
}

export interface EdhrecTag {
  count: number
  slug: string
  value: string
}

export interface EdhrecArticle {
  title: string
  url: string
  date?: string
  excerpt?: string
  image?: string
  author?: string
}

export interface EdhrecCombo {
  title: string
  url: string
}

export interface EdhrecCommanderPage {
  header: string
  /** Scryfall id of the commander card (EDHREC uses Scryfall ids) */
  cardId?: string
  articles: EdhrecArticle[]
  combos: EdhrecCombo[]
  manaCurve: Record<string, number>
  numDecks?: number
  rank?: number
  salt?: number
  similar: string[]
  tags: EdhrecTag[]
  cardlists: EdhrecCardList[]
  typeCounts: Record<string, number>
  bracketCounts: Record<string, number>
  /** colour identity of the commander (WUBRG letters) */
  colorIdentity?: string[]
}

export interface EdhrecDeck {
  header: string
  commanders: string[]
  /** [name, quantity][] grouped by type */
  cards: Record<string, [string, number][]>
  total: number
}

const memo = new Map<string, Promise<unknown>>()
async function getJson<T>(path: string): Promise<T> {
  const url = `${BASE}/${path}`
  const hit = memo.get(url)
  if (hit) return hit as Promise<T>
  const p = fetch(url).then(async (r) => {
    if (!r.ok) throw new Error(`EDHREC ${r.status}`)
    return r.json() as Promise<T>
  })
  p.catch(() => memo.delete(url))
  memo.set(url, p)
  return p
}

function parseMaybe<T>(v: unknown, fallback: T): T {
  if (v == null) return fallback
  if (typeof v === 'string') {
    try {
      return JSON.parse(v.replace(/'/g, '"')) as T
    } catch {
      return fallback
    }
  }
  return v as T
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Raw = any

export async function getCommanderPage(name: string, theme?: string): Promise<EdhrecCommanderPage> {
  const slug = edhrecSlug(name)
  const d: Raw = await getJson(`commanders/${slug}${theme ? `/${theme}` : ''}.json`)
  const jd = d?.container?.json_dict ?? {}
  const typeCounts: Record<string, number> = {}
  for (const k of ['creature', 'instant', 'sorcery', 'artifact', 'enchantment', 'battle', 'planeswalker', 'land']) {
    if (d[k] != null) typeCounts[k] = Number(d[k])
  }
  const panels = d.panels ?? {}
  const articles: EdhrecArticle[] = (panels.articles ?? []).map((a: Raw) => ({
    title: a.value,
    url: a.href,
    date: a.date,
    excerpt: a.excerpt,
    image: a.media,
    author: a.author?.name,
  }))
  const combos: EdhrecCombo[] = (panels.combocounts ?? [])
    .filter((c: Raw) => c.href && !/^See More/i.test(c.value))
    .map((c: Raw) => ({ title: c.value, url: `https://edhrec.com${c.href}` }))
  return {
    header: d.header,
    cardId: jd.card?.id,
    articles,
    combos,
    manaCurve: panels.mana_curve ?? {},
    numDecks: jd.card?.num_decks,
    rank: jd.card?.rank,
    salt: jd.card?.salt,
    similar: parseMaybe<string[]>(d.similar, []),
    tags: parseMaybe<EdhrecTag[]>(d.tag_counts, []),
    cardlists: (jd.cardlists ?? []) as EdhrecCardList[],
    typeCounts,
    bracketCounts: parseMaybe<Record<string, number>>(d.bracket_counts, {}),
    colorIdentity: jd.card?.color_identity,
  }
}

/** Average deck for a commander. `variant` can be a theme slug (e.g. "tokens") or "budget"/"expensive". */
export async function getAverageDeck(name: string, variant?: string): Promise<EdhrecDeck> {
  const slug = edhrecSlug(name)
  const d: Raw = await getJson(`average-decks/${slug}${variant ? `/${variant}` : ''}.json`)
  const deck = d.deck ?? {}
  const cards: Record<string, [string, number][]> = deck.cards ?? {}
  const total = Object.values(cards).reduce((s, arr) => s + arr.reduce((a, [, q]) => a + q, 0), 0) + (deck.commander?.length ?? 0)
  return { header: d.header, commanders: deck.commander ?? [name], cards, total }
}

export interface EdhrecDeckGroup {
  header: string
  cards: { name: string; id?: string; qty: number }[]
}

export interface EdhrecDeckDetailed extends EdhrecDeck {
  /** Scryfall id of the commander (if known) */
  commanderIds: string[]
  groups: EdhrecDeckGroup[]
  tags: EdhrecTag[]
  sourceUrl: string
}

/** Average deck incl. Scryfall ids per card (for images without extra API calls). */
export async function getAverageDeckDetailed(name: string, variant?: string): Promise<EdhrecDeckDetailed> {
  const slug = edhrecSlug(name)
  const d: Raw = await getJson(`average-decks/${slug}${variant ? `/${variant}` : ''}.json`)
  const deck = d.deck ?? {}
  const cards: Record<string, [string, number][]> = deck.cards ?? {}
  const qty = new Map<string, number>()
  Object.values(cards).flat().forEach(([n, q]) => qty.set(n, q))
  const jd = d?.container?.json_dict ?? {}
  const groups: EdhrecDeckGroup[] = (jd.cardlists ?? []).map((cl: Raw) => ({
    header: GROUP_DE[cl.header] ?? cl.header,
    cards: (cl.cardviews ?? []).map((c: Raw) => ({ name: c.name, id: c.id, qty: qty.get(c.name) ?? 1 })),
  }))
  const total = Object.values(cards).reduce((s, arr) => s + arr.reduce((a, [, q]) => a + q, 0), 0) + (deck.commander?.length ?? 0)
  const cmdIds: string[] = ((d.archidekt ?? []) as Raw[]).filter((x) => x.c === 'c').map((x) => x.u)
  return {
    header: d.header,
    commanders: deck.commander ?? [name],
    commanderIds: cmdIds,
    cards,
    total,
    groups,
    tags: parseMaybe<EdhrecTag[]>(d.tag_counts, []),
    sourceUrl: `https://edhrec.com/average-decks/${slug}${variant ? `/${variant}` : ''}`,
  }
}

const GROUP_DE: Record<string, string> = {
  Creatures: 'Kreaturen',
  Instants: 'Spontanzauber',
  Sorceries: 'Hexereien',
  Artifacts: 'Artefakte',
  Enchantments: 'Verzauberungen',
  Planeswalkers: 'Planeswalker',
  Lands: 'Länder',
  Basics: 'Standardländer',
  Battles: 'Schlachten',
  'New Cards': 'Neue Karten',
  'Top Cards': 'Top-Karten',
  'High Synergy Cards': 'Hohe Synergie',
  'Game Changers': 'Game Changers',
  'Utility Artifacts': 'Utility-Artefakte',
  'Utility Lands': 'Utility-Länder',
  'Mana Artifacts': 'Mana-Artefakte',
  'High Lift Cards': 'Hohe Synergie',
  'Past 2 Years': 'Top-Karten',
  'Past Month': 'Top-Karten',
  'Past Week': 'Top-Karten',
  'Top Lands': 'Top-Länder',
  'Basic Lands': 'Standardländer',
  'Top Commanders': 'Top-Commander',
  'New Commanders': 'Neue Commander',
  Companions: 'Companions',
}

export function edhrecGroupLabel(header: string) {
  return GROUP_DE[header] ?? header
}

export type Timeframe = 'week' | 'month' | 'year'

export interface TopCommander {
  id?: string
  name: string
  sanitized: string
  numDecks: number
  rank: number
}

export async function getTopCommanders(timeframe: Timeframe = 'week'): Promise<TopCommander[]> {
  const d: Raw = await getJson(`commanders/${timeframe}.json`)
  const list: EdhrecCardView[] = d?.container?.json_dict?.cardlists?.[0]?.cardviews ?? []
  return list.map((c, i) => ({ id: c.id, name: c.name, sanitized: c.sanitized, numDecks: c.num_decks ?? 0, rank: c.rank ?? i + 1 }))
}

export function edhrecUrl(name: string) {
  return `https://edhrec.com/commanders/${edhrecSlug(name)}`
}

// ------------------------------------------------------------------ discovery lists (verified endpoints)
// Working (Dec 2026): commanders/<week|month|year|colour>[/<bracket>].json, tags/<theme>.json,
// top/<week|month|year|salt|white|blue|black|red|green|colorless|creatures|lands…>.json, sets/<code>.json,
// commanders/<slug>/<bracket|theme>.json, average-decks/<slug>/<bracket|theme|budget|expensive>.json.
// 403: commanders.json, themes.json, top/gamechangers.json, salt.json, tags/value.json, tags/superfriends.json.

export interface EdhrecListCard {
  id?: string
  name: string
  slug: string
  numDecks: number
  potentialDecks?: number
  /** % of potential decks (top lists / commander pages) */
  inclusion?: number
  synergy?: number
  /** how much more often than in other decks of these colours (EDHREC "lift", 1 = as often) */
  lift?: number
  salt?: number
  trend?: number
  rank: number
}

function toListCard(c: Raw, i: number): EdhrecListCard {
  const num = c.num_decks ?? c.inclusion ?? 0
  return {
    id: c.id,
    name: c.name,
    slug: c.sanitized ?? edhrecSlug(c.name),
    numDecks: num,
    potentialDecks: c.potential_decks || undefined,
    inclusion: c.potential_decks ? Math.round((100 * num) / c.potential_decks) : undefined,
    synergy: typeof c.synergy === 'number' ? c.synergy : undefined,
    lift: typeof c.lift === 'number' ? c.lift : undefined,
    salt: typeof c.salt === 'number' ? c.salt : undefined,
    trend: typeof c.trend_zscore === 'number' ? c.trend_zscore : undefined,
    rank: i + 1,
  }
}

/** EDHREC colour slugs keyed by WUBRG-ordered colour string ('' = colourless). */
export const EDHREC_COLOR_SLUG: Record<string, string> = {
  '': 'colorless',
  W: 'mono-white', U: 'mono-blue', B: 'mono-black', R: 'mono-red', G: 'mono-green',
  WU: 'azorius', UB: 'dimir', BR: 'rakdos', RG: 'gruul', WG: 'selesnya', WB: 'orzhov', UR: 'izzet', BG: 'golgari', WR: 'boros', UG: 'simic',
  WUB: 'esper', UBR: 'grixis', BRG: 'jund', WRG: 'naya', WUG: 'bant', WBG: 'abzan', WUR: 'jeskai', UBG: 'sultai', WBR: 'mardu', URG: 'temur',
  WUBR: 'yore-tiller', UBRG: 'glint-eye', WBRG: 'dune-brood', WURG: 'ink-treader', WUBG: 'witch-maw', WUBRG: 'five-color',
}

export function colorSlug(colors: string[]): string {
  const key = 'WUBRG'.split('').filter((c) => colors.includes(c)).join('')
  return EDHREC_COLOR_SLUG[key]
}

/** Power brackets as EDHREC slugs (bracket 1–5). */
export const EDHREC_BRACKETS = [
  { value: 'exhibition', n: 1, label: 'Exhibition', hint: 'Thema & Spaß' },
  { value: 'core', n: 2, label: 'Core', hint: 'Precon-Niveau' },
  { value: 'upgraded', n: 3, label: 'Upgraded', hint: 'Verbessert, ≤3 Game Changer' },
  { value: 'optimized', n: 4, label: 'Optimized', hint: 'Stark, ohne Limits' },
  { value: 'cedh', n: 5, label: 'cEDH', hint: 'Turnier' },
] as const
export type EdhrecBracket = (typeof EDHREC_BRACKETS)[number]['value']

/** Curated themes that have a working tags/<slug>.json page (German labels). */
export const EDHREC_THEMES: { slug: string; label: string }[] = [
  { slug: 'tokens', label: 'Tokens' },
  { slug: 'aristocrats', label: 'Aristocrats' },
  { slug: 'voltron', label: 'Voltron' },
  { slug: 'spellslinger', label: 'Spellslinger' },
  { slug: 'landfall', label: 'Landfall' },
  { slug: 'plus-1-plus-1-counters', label: '+1/+1-Marken' },
  { slug: 'artifacts', label: 'Artefakte' },
  { slug: 'enchantress', label: 'Verzauberungen' },
  { slug: 'reanimator', label: 'Reanimator' },
  { slug: 'graveyard', label: 'Friedhof' },
  { slug: 'lifegain', label: 'Lebenspunkte' },
  { slug: 'mill', label: 'Mill' },
  { slug: 'blink', label: 'Blink' },
  { slug: 'treasure', label: 'Schätze' },
  { slug: 'sacrifice', label: 'Opfern' },
  { slug: 'wheels', label: 'Wheels' },
  { slug: 'storm', label: 'Storm' },
  { slug: 'dragons', label: 'Drachen' },
  { slug: 'elves', label: 'Elfen' },
  { slug: 'zombies', label: 'Zombies' },
  { slug: 'control', label: 'Kontrolle' },
  { slug: 'combo', label: 'Combo' },
  { slug: 'aggro', label: 'Aggro' },
  { slug: 'stax', label: 'Stax' },
  { slug: 'group-hug', label: 'Group Hug' },
]

/**
 * Commander list: by colour identity (+ optional bracket), by theme, or the top list of a timeframe.
 * Theme pages contain "Top Commanders" (24) + "New Commanders".
 */
export async function getCommanderList(opts: { colors?: string[]; bracket?: EdhrecBracket; theme?: string; timeframe?: Timeframe }): Promise<EdhrecListCard[]> {
  let path: string
  if (opts.theme) path = `tags/${opts.theme}${opts.colors ? `/${colorSlug(opts.colors)}` : ''}.json`
  else if (opts.colors) path = `commanders/${colorSlug(opts.colors)}${opts.bracket ? `/${opts.bracket}` : ''}.json`
  else path = `commanders/${opts.timeframe ?? 'week'}.json`
  const d: Raw = await getJson(path)
  const lists: Raw[] = d?.container?.json_dict?.cardlists ?? []
  const pick = opts.theme ? lists.filter((l) => /commanders/i.test(l.tag ?? l.header)) : lists.slice(0, 1)
  const seen = new Set<string>()
  const out: EdhrecListCard[] = []
  for (const l of pick)
    for (const c of l.cardviews ?? []) {
      if (seen.has(c.name)) continue
      seen.add(c.name)
      out.push(toListCard(c, out.length))
    }
  return out.sort((a, b) => b.numDecks - a.numDecks).map((c, i) => ({ ...c, rank: i + 1 }))
}

/**
 * How many EDHREC decks every commander of one colour identity leads – all pages of EDHREC's colour
 * list (about 100 commanders per page, most played first). Keyed by EDHREC slug (front face; partner
 * pairs have their own combined entry).
 */
export async function getCommanderDeckCounts(colors: string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>()
  const slug = colorSlug(colors)
  if (!slug) return out
  const d: Raw = await getJson(`commanders/${slug}.json`)
  const first = d?.container?.json_dict?.cardlists?.[0]
  const add = (views: Raw[] | undefined) => {
    for (const c of views ?? []) {
      const key = c.sanitized ?? edhrecSlug(c.name)
      if (!out.has(key)) out.set(key, Number(c.num_decks ?? 0))
    }
  }
  add(first?.cardviews)
  let more: string | undefined = first?.more
  for (let page = 0; more && page < 12; page++) {
    const p: Raw = await getJson(more).catch(() => null)
    if (!p) break
    add(p.cardviews)
    more = p.more
  }
  return out
}

export type TopCardList = 'week' | 'month' | 'year' | 'salt' | 'white' | 'blue' | 'black' | 'red' | 'green' | 'colorless' | 'creatures' | 'lands'

/** Top cards (by timeframe, colour or type) or the "saltiest" cards. */
export async function getTopCards(list: TopCardList): Promise<EdhrecListCard[]> {
  const d: Raw = await getJson(`top/${list}.json`)
  const first: Raw[] = d?.container?.json_dict?.cardlists?.[0]?.cardviews ?? []
  return first.map(toListCard)
}

/** Commanders of a set (EDHREC set page – includes child sets, with deck counts). */
export async function getSetCommanders(code: string): Promise<EdhrecListCard[]> {
  const d: Raw = await getJson(`sets/${code.toLowerCase()}.json`)
  const lists: Raw[] = d?.container?.json_dict?.cardlists ?? []
  const out: EdhrecListCard[] = []
  const seen = new Set<string>()
  for (const l of lists.filter((x) => /^commanders/i.test(x.tag ?? x.header)))
    for (const c of l.cardviews ?? []) {
      if (seen.has(c.name)) continue
      seen.add(c.name)
      out.push(toListCard(c, out.length))
    }
  return out.sort((a, b) => b.numDecks - a.numDecks).map((c, i) => ({ ...c, rank: i + 1 }))
}

/** Card lists of a commander page as flat list cards (top cards, high synergy, …). */
export function commanderCardLists(page: EdhrecCommanderPage): { header: string; tag: string; cards: EdhrecListCard[] }[] {
  return page.cardlists.map((l) => ({ header: edhrecGroupLabel(l.header), tag: l.tag, cards: (l.cardviews as Raw[]).map(toListCard) }))
}

// ------------------------------------------------------------------ commander page for a deck (partners)

/** Commander page for one or two commanders (partner pages exist as "a-b"); falls back to the first one. */
export async function getCommanderPageForDeck(names: string[], theme?: string): Promise<EdhrecCommanderPage> {
  const [a, b] = names
  if (b) {
    const pair = `${edhrecSlug(a)}-${edhrecSlug(b)}`
    try {
      return await getCommanderPage(pair, theme)
    } catch {
      /* no partner page (or theme) → first commander */
    }
  }
  return getCommanderPage(a, theme)
}

// ------------------------------------------------------------------ combos (per colour identity)

export interface EdhrecColorCombo {
  /** card names (front faces as EDHREC writes them) */
  cards: string[]
  /** Scryfall ids of the pieces (same order) */
  ids: (string | undefined)[]
  results: string[]
  /** community vote on the lowest fitting bracket: "4-5", "3", "any" – often missing */
  bracket?: string
  /** 0–1, how early the combo usually goes off (from the same vote) */
  early?: number
  /** decks with the combo on EDHREC */
  count: number
  url: string
}

/**
 * The most played combos of exactly one colour identity (first page = top 100 on EDHREC).
 * Combos of a deck are found by asking every sub-identity (see `combosForIdentity`).
 */
export async function getColorCombos(colorSlugName: string): Promise<EdhrecColorCombo[]> {
  const d: Raw = await getJson(`combos/${colorSlugName}.json`)
  const lists: Raw[] = d?.container?.json_dict?.cardlists ?? []
  return lists
    .filter((l) => Array.isArray(l.cardviews) && l.cardviews.length >= 2)
    .map((l) => ({
      cards: (l.cardviews as Raw[]).map((c) => String(c.name)),
      ids: (l.cardviews as Raw[]).map((c) => (typeof c.id === 'string' ? c.id : undefined)),
      results: (l.combo?.results ?? []) as string[],
      bracket: l.combo?.comboVote?.bracket ?? undefined,
      early: typeof l.combo?.comboVote?.earlyScore === 'number' ? l.combo.comboVote.earlyScore : undefined,
      count: Number(l.combo?.count ?? 0),
      url: `https://edhrec.com${l.href ?? `/combos/${colorSlugName}`}`,
    }))
}

/** All colour slugs a deck of this identity can contain (every subset, incl. colourless). */
export function identitySubsets(colors: string[]): string[] {
  const ci = 'WUBRG'.split('').filter((c) => colors.includes(c))
  const out: string[] = []
  for (let mask = 0; mask < 1 << ci.length; mask++) out.push(colorSlug(ci.filter((_, i) => mask & (1 << i))))
  return out
}

/** Top combos for every sub-identity of `colors` (failed pages are skipped). */
export async function combosForIdentity(colors: string[]): Promise<EdhrecColorCombo[]> {
  const slugs = identitySubsets(colors)
  const out: EdhrecColorCombo[] = []
  // a handful at a time – five colours are 32 pages
  for (let i = 0; i < slugs.length; i += 6) {
    const res = await Promise.allSettled(slugs.slice(i, i + 6).map((s) => getColorCombos(s)))
    for (const r of res) if (r.status === 'fulfilled') out.push(...r.value)
  }
  return out
}

// ------------------------------------------------------------------ real decks of players

/** One real, individual deck from EDHREC's deck table (contents only on EDHREC itself). */
export interface EdhrecUserDeck {
  hash: string
  /** ISO date (yyyy-mm-dd) of the last save */
  date: string
  /** total price in USD as computed by EDHREC */
  price: number
  salt?: number
  /** bracket the owner chose (1–5) – often missing */
  bracket?: number
  tags: string[]
  types: { creature: number; instant: number; sorcery: number; artifact: number; enchantment: number; planeswalker: number; battle: number; land: number }
  url: string
}

export interface EdhrecUserDecks {
  header: string
  decks: EdhrecUserDeck[]
  bracketCounts: Record<string, number>
  budgetCounts: Record<string, number>
  tags: EdhrecTag[]
}

export const edhrecDeckUrl = (hash: string) => `https://edhrec.com/deckpreview/${hash}`

/**
 * Individual decks of players for a commander (EDHREC deck table, ~2 years, newest first).
 * `variant` filters on EDHREC's side: a bracket slug, "budget"/"expensive" or a theme slug.
 * Without a variant very popular commanders are several MB – prefer a variant for those.
 */
export async function getCommanderDecks(name: string, variant?: string): Promise<EdhrecUserDecks> {
  const slug = edhrecSlug(name)
  const d: Raw = await getJson(`decks/${slug}${variant ? `/${variant}` : ''}.json`)
  const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0)
  const decks: EdhrecUserDeck[] = ((d.table ?? []) as Raw[])
    .filter((r) => typeof r?.urlhash === 'string')
    .map((r) => ({
      hash: r.urlhash,
      date: String(r.savedate ?? ''),
      price: n(r.price),
      salt: typeof r.salt === 'number' ? r.salt : undefined,
      bracket: typeof r.bracket === 'number' && r.bracket >= 1 && r.bracket <= 5 ? r.bracket : undefined,
      tags: Array.isArray(r.tags) ? (r.tags as unknown[]).map(String) : [],
      types: {
        creature: n(r.creature),
        instant: n(r.instant),
        sorcery: n(r.sorcery),
        artifact: n(r.artifact),
        enchantment: n(r.enchantment),
        planeswalker: n(r.planeswalker),
        battle: n(r.battle),
        land: n(r.land),
      },
      url: edhrecDeckUrl(r.urlhash),
    }))
  return {
    header: d.header ?? '',
    decks,
    bracketCounts: parseMaybe<Record<string, number>>(d.bracket_counts, {}),
    budgetCounts: parseMaybe<Record<string, number>>(d.budget_counts, {}),
    tags: parseMaybe<EdhrecTag[]>(d.tag_counts, []),
  }
}

// ------------------------------------------------------------------ card pages

export interface EdhrecVendorPrice {
  vendor: string
  price: number
  currency: '€' | '$'
}

export interface EdhrecCardPage {
  name: string
  id?: string
  /** decks that play the card */
  numDecks: number
  /** decks that could play it (colour identity fits) */
  potentialDecks: number
  /** numDecks / potentialDecks in % */
  inclusion?: number
  salt?: number
  similar: string[]
  /** colour identities of the decks that play it, most first */
  colors: { slug: string; label: string; count: number }[]
  topCommanders: EdhrecListCard[]
  newCommanders: EdhrecListCard[]
  /** cards often played together with it (top, high lift, per type) */
  lists: { header: string; tag: string; cards: EdhrecListCard[] }[]
  prices: EdhrecVendorPrice[]
  articles: EdhrecArticle[]
  url: string
}

const VENDORS: { key: string; label: string; currency: '€' | '$' }[] = [
  { key: 'cardmarket', label: 'Cardmarket', currency: '€' },
  { key: 'tcgplayer', label: 'TCGplayer', currency: '$' },
  { key: 'cardkingdom', label: 'Card Kingdom', currency: '$' },
  { key: 'manapool', label: 'Mana Pool', currency: '$' },
  { key: 'scg', label: 'Star City Games', currency: '$' },
]

/** EDHREC's page of a single card: how often and with which commanders it is played. */
export async function getCardPage(name: string): Promise<EdhrecCardPage> {
  const slug = edhrecSlug(name)
  const d: Raw = await getJson(`cards/${slug}.json`)
  const jd = d?.container?.json_dict ?? {}
  const card = jd.card ?? {}
  const lists: Raw[] = jd.cardlists ?? []
  const pick = (tag: string) => (lists.find((l) => l.tag === tag)?.cardviews ?? []).map(toListCard) as EdhrecListCard[]
  const num = Number(card.num_decks ?? 0)
  const pot = Number(card.potential_decks ?? 0)
  const prices: EdhrecVendorPrice[] = []
  for (const v of VENDORS) {
    const p = card.prices?.[v.key]?.price
    if (typeof p === 'number' && p > 0) prices.push({ vendor: v.label, price: p, currency: v.currency })
  }
  const panels = d.panels ?? {}
  return {
    name: card.name ?? name,
    id: card.id,
    numDecks: num,
    potentialDecks: pot,
    inclusion: pot ? (100 * num) / pot : undefined,
    salt: typeof card.salt === 'number' ? card.salt : undefined,
    similar: parseMaybe<string[]>(d.similar, []),
    colors: ((panels.colorlinks ?? []) as Raw[]).map((c) => ({ slug: c.slug, label: c.value, count: Number(c.count ?? 0) })),
    topCommanders: pick('topcommanders'),
    newCommanders: pick('newcommanders'),
    lists: lists
      .filter((l) => !/commanders$/.test(l.tag ?? ''))
      .map((l) => ({ header: edhrecGroupLabel(l.header), tag: l.tag, cards: ((l.cardviews ?? []) as Raw[]).map(toListCard) }))
      .filter((l) => l.cards.length),
    prices,
    articles: ((panels.articles ?? []) as Raw[]).map((a) => ({ title: a.value, url: a.href, date: a.date, author: a.author?.name })),
    url: `https://edhrec.com/cards/${slug}`,
  }
}

/**
 * Combos that contain a card: EDHREC's top combos of the card's own colour identity and of every
 * identity with one more colour (combos pages are per exact identity).
 */
export async function combosWithCard(name: string, colors: string[]): Promise<EdhrecColorCombo[]> {
  const ci = 'WUBRG'.split('').filter((c) => colors.includes(c))
  const slugs = [colorSlug(ci), ...'WUBRG'.split('').filter((c) => !ci.includes(c)).map((c) => colorSlug([...ci, c]))]
  const res = await Promise.allSettled(slugs.map((s) => getColorCombos(s)))
  const n = name.split(' // ')[0].toLowerCase()
  const seen = new Set<string>()
  const out: EdhrecColorCombo[] = []
  for (const r of res) {
    if (r.status !== 'fulfilled') continue
    for (const c of r.value) {
      if (!c.cards.some((x) => x.split(' // ')[0].toLowerCase() === n)) continue
      const key = [...c.cards].sort().join('|')
      if (seen.has(key)) continue
      seen.add(key)
      out.push(c)
    }
  }
  if (!out.length && res.every((r) => r.status === 'rejected')) throw new Error('Combos konnten nicht geladen werden')
  return out.sort((a, b) => a.cards.length - b.cards.length || b.count - a.count)
}

// ------------------------------------------------------------------ card library (top lists, land bases, salt, banned, tags)

export interface EdhrecLibList {
  /** EDHREC header ("Creatures", "Fetch Lands", "September 2024" …) */
  header: string
  tag: string
  cards: EdhrecListCard[]
}

export interface EdhrecLibPage {
  header: string
  lists: EdhrecLibList[]
}

/**
 * Any EDHREC page with card lists, e.g. `top/week`, `top/golgari/month`, `top/creatures`, `lands/mono-white`,
 * `top/salt`, `banned`, `companions`, `tags/tokens/golgari`.
 */
export async function getEdhrecLists(path: string): Promise<EdhrecLibPage> {
  const d: Raw = await getJson(`${path}.json`)
  const lists: Raw[] = d?.container?.json_dict?.cardlists ?? []
  return {
    header: String(d?.header ?? ''),
    lists: lists
      .filter((l) => Array.isArray(l.cardviews) && l.cardviews.length > 0)
      .map((l) => ({ header: String(l.header ?? ''), tag: String(l.tag ?? ''), cards: (l.cardviews as Raw[]).map((c, i) => toListCard(c, i)) })),
  }
}

/** Colour slug of the top/<colour> pages – mono colours are plain "white", "blue" … there. */
export function topColorSlug(colors: string[]): string {
  const s = colorSlug(colors)
  return s.startsWith('mono-') ? s.slice(5) : s
}

export interface EdhrecTagInfo {
  name: string
  slug: string
  numDecks: number
}

/** All ~400 EDHREC themes (incl. typal ones like "Elves"), most popular first. */
export async function getEdhrecTags(): Promise<EdhrecTagInfo[]> {
  const d: Raw = await getJson('tags.json')
  const lists: Raw[] = d?.container?.json_dict?.cardlists ?? []
  const out: EdhrecTagInfo[] = []
  for (const l of lists)
    for (const c of l.cardviews ?? []) {
      const m = /^\/tags\/([^/]+)/.exec(String(c.url ?? ''))
      if (m) out.push({ name: String(c.name), slug: m[1], numDecks: Number(c.num_decks ?? 0) })
    }
  return out.sort((a, b) => b.numDecks - a.numDecks)
}

export interface EdhrecComboIdentity {
  colors: string[]
  label: string
  slug: string
  count: number
}

/** Colour identities with the number of known combos (EDHREC combos overview). */
export async function getComboIdentities(): Promise<EdhrecComboIdentity[]> {
  const d: Raw = await getJson('combos.json')
  const out: EdhrecComboIdentity[] = []
  for (const g of (d?.related_info ?? []) as Raw[])
    for (const it of g.items ?? []) {
      const m = /^\/combos\/([^/]+)$/.exec(String(it.url ?? ''))
      if (!m) continue
      out.push({ colors: ((it.colors ?? []) as string[]).filter((c) => c !== 'c').map((c) => c.toUpperCase()), label: String(it.textLeft ?? m[1]), slug: m[1], count: Number(it.count ?? 0) })
    }
  return out
}
