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
