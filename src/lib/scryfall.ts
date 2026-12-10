/**
 * Scryfall API client (https://scryfall.com/docs/api).
 * - CORS enabled, no key required. Scryfall asks for 50–100 ms between requests.
 * - Results are cached in memory; single cards are also cached in IndexedDB (see cardCache).
 */
import { cacheCards, getCachedCardByName, getCachedCardById } from './cardCache'

export const SCRYFALL = 'https://api.scryfall.com'

export type Color = 'W' | 'U' | 'B' | 'R' | 'G'
export const COLORS: Color[] = ['W', 'U', 'B', 'R', 'G']

export interface ImageUris {
  small: string
  normal: string
  large: string
  png?: string
  art_crop: string
  border_crop?: string
}

export interface CardFace {
  name: string
  mana_cost?: string
  type_line?: string
  oracle_text?: string
  power?: string
  toughness?: string
  loyalty?: string
  defense?: string
  colors?: Color[]
  image_uris?: ImageUris
  flavor_text?: string
}

export interface ScryfallCard {
  object: 'card'
  id: string
  oracle_id?: string
  name: string
  lang?: string
  layout: string
  released_at?: string
  mana_cost?: string
  cmc: number
  type_line: string
  oracle_text?: string
  power?: string
  toughness?: string
  loyalty?: string
  defense?: string
  colors?: Color[]
  color_identity: Color[]
  keywords?: string[]
  produced_mana?: string[]
  legalities?: Record<string, 'legal' | 'not_legal' | 'banned' | 'restricted'>
  set: string
  set_name: string
  set_type?: string
  collector_number: string
  rarity: 'common' | 'uncommon' | 'rare' | 'mythic' | 'special' | 'bonus'
  artist?: string
  flavor_text?: string
  image_uris?: ImageUris
  card_faces?: CardFace[]
  edhrec_rank?: number
  prices?: { usd?: string | null; usd_foil?: string | null; eur?: string | null; eur_foil?: string | null; tix?: string | null }
  related_uris?: Record<string, string>
  purchase_uris?: Record<string, string>
  scryfall_uri?: string
  game_changer?: boolean
  all_parts?: { id: string; component: string; name: string; type_line: string; uri: string }[]
  printed_name?: string
  /** Universes Beyond alternate name printed on the card (e.g. "Newfound Adventure" = Farseek) */
  flavor_name?: string
  // print-level details (used by the print picker)
  frame?: string
  frame_effects?: string[]
  border_color?: string
  full_art?: boolean
  promo?: boolean
  promo_types?: string[]
  finishes?: string[]
  digital?: boolean
  illustration_id?: string
  textless?: boolean
  variation?: boolean
  oversized?: boolean
  set_id?: string
  highres_image?: boolean
  image_status?: string
}

export interface ScryfallSet {
  object: 'set'
  id: string
  code: string
  name: string
  set_type: string
  released_at?: string
  card_count: number
  digital: boolean
  icon_svg_uri: string
  parent_set_code?: string
  scryfall_uri: string
  search_uri: string
}

export interface ScryfallList<T> {
  object: 'list'
  data: T[]
  has_more: boolean
  next_page?: string
  total_cards?: number
}

// ---------------------------------------------------------------- request queue

let lastRequest = 0
let chain: Promise<unknown> = Promise.resolve()
const MIN_GAP = 90

function throttle<T>(fn: () => Promise<T>): Promise<T> {
  const run = chain.then(async () => {
    const wait = Math.max(0, lastRequest + MIN_GAP - Date.now())
    if (wait) await new Promise((r) => setTimeout(r, wait))
    lastRequest = Date.now()
    return fn()
  })
  chain = run.catch(() => undefined)
  return run
}

const memo = new Map<string, Promise<unknown>>()

export class ScryfallError extends Error {
  status: number
  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

async function getJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await throttle(() => fetch(url, { ...init, headers: { Accept: 'application/json', ...(init?.headers || {}) } }))
  if (!res.ok) {
    let msg = `Scryfall ${res.status}`
    try {
      const body = await res.json()
      if (body?.details) msg = body.details
    } catch {
      /* ignore */
    }
    throw new ScryfallError(msg, res.status)
  }
  return res.json() as Promise<T>
}

function cached<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const hit = memo.get(key)
  if (hit) return hit as Promise<T>
  const p = fn().catch((e) => {
    memo.delete(key)
    throw e
  })
  memo.set(key, p)
  return p
}

// ---------------------------------------------------------------- helpers

/** Front image for any layout (DFCs keep images on faces). */
export function cardImage(card: Pick<ScryfallCard, 'image_uris' | 'card_faces'> | undefined | null, size: keyof ImageUris = 'normal', face = 0): string | undefined {
  if (!card) return undefined
  const faceImg = card.card_faces?.[face]?.image_uris?.[size]
  if (face > 0 && faceImg) return faceImg
  return card.image_uris?.[size] ?? card.card_faces?.[0]?.image_uris?.[size] ?? undefined
}

export function isDoubleFaced(card: Pick<ScryfallCard, 'card_faces' | 'image_uris'>): boolean {
  return !!card.card_faces && card.card_faces.length > 1 && !!card.card_faces[1]?.image_uris
}

export function oracleText(card: Pick<ScryfallCard, 'oracle_text' | 'card_faces'>): string {
  if (card.oracle_text) return card.oracle_text
  return (card.card_faces || []).map((f) => f.oracle_text || '').join('\n//\n')
}

export function isCommanderEligible(card: ScryfallCard): boolean {
  const tl = card.type_line || ''
  const text = oracleText(card)
  if (/Legendary/.test(tl) && /(Creature|Vehicle|Spacecraft)/.test(tl)) return true
  if (/can be your commander/i.test(text)) return true
  if (/Legendary/.test(tl) && /Background/.test(tl)) return false
  return false
}

export function hasPartner(card: ScryfallCard): boolean {
  const kw = card.keywords || []
  return kw.some((k) => /^Partner/.test(k)) || /Choose a Background|Friends forever|Doctor's companion/i.test(oracleText(card))
}

export function priceEur(card: Pick<ScryfallCard, 'prices'>): number | null {
  const p = card.prices?.eur ?? card.prices?.eur_foil
  return p ? Number(p) : null
}
export function priceUsd(card: Pick<ScryfallCard, 'prices'>): number | null {
  const p = card.prices?.usd ?? card.prices?.usd_foil
  return p ? Number(p) : null
}

/** Direct Scryfall image URL from a card id (no API call needed). `png` = 745×1040 print quality. */
export function imageById(id: string, size: 'small' | 'normal' | 'large' | 'art_crop' | 'png' = 'normal', back = false): string {
  const ext = size === 'png' ? 'png' : 'jpg'
  return `https://cards.scryfall.io/${size}/${back ? 'back' : 'front'}/${id[0]}/${id[1]}/${id}.${ext}`
}

export function symbolUrl(symbol: string): string {
  // "{2/W}" -> "2W", "{T}" -> "T"
  const s = symbol.replace(/[{}]/g, '').replace(/\//g, '')
  return `https://svgs.scryfall.io/card-symbols/${encodeURIComponent(s)}.svg`
}

export function setIconUrl(code: string): string {
  return `https://svgs.scryfall.io/sets/${code.toLowerCase()}.svg`
}

export function scryfallSearchUrl(q: string) {
  return `https://scryfall.com/search?q=${encodeURIComponent(q)}`
}

// ---------------------------------------------------------------- endpoints

export interface SearchOptions {
  order?: 'name' | 'released' | 'set' | 'rarity' | 'color' | 'usd' | 'eur' | 'cmc' | 'power' | 'toughness' | 'edhrec' | 'penny' | 'artist' | 'review'
  dir?: 'auto' | 'asc' | 'desc'
  unique?: 'cards' | 'art' | 'prints'
  page?: number
  includeExtras?: boolean
  includeVariations?: boolean
}

export async function searchCards(q: string, opts: SearchOptions = {}): Promise<ScryfallList<ScryfallCard>> {
  const params = new URLSearchParams({ q })
  if (opts.order) params.set('order', opts.order)
  if (opts.dir) params.set('dir', opts.dir)
  if (opts.unique) params.set('unique', opts.unique)
  if (opts.page) params.set('page', String(opts.page))
  if (opts.includeExtras) params.set('include_extras', 'true')
  if (opts.includeVariations) params.set('include_variations', 'true')
  const url = `${SCRYFALL}/cards/search?${params}`
  return cached(url, async () => {
    try {
      const list = await getJson<ScryfallList<ScryfallCard>>(url)
      void cacheCards(list.data)
      return list
    } catch (e) {
      if (e instanceof ScryfallError && e.status === 404) return { object: 'list', data: [], has_more: false, total_cards: 0 } as ScryfallList<ScryfallCard>
      throw e
    }
  })
}

/** Follows `next_page` links. */
export async function searchMore(nextPage: string): Promise<ScryfallList<ScryfallCard>> {
  return cached(nextPage, async () => {
    const list = await getJson<ScryfallList<ScryfallCard>>(nextPage)
    void cacheCards(list.data)
    return list
  })
}

export async function autocomplete(q: string): Promise<string[]> {
  if (q.trim().length < 2) return []
  const url = `${SCRYFALL}/cards/autocomplete?q=${encodeURIComponent(q)}`
  return cached(url, async () => (await getJson<{ data: string[] }>(url)).data)
}

export async function getCardByName(name: string, set?: string): Promise<ScryfallCard> {
  if (!set) {
    const local = await getCachedCardByName(name)
    if (local) return local
  }
  const url = `${SCRYFALL}/cards/named?exact=${encodeURIComponent(name)}${set ? `&set=${set}` : ''}`
  return cached(url, async () => {
    try {
      const c = await getJson<ScryfallCard>(url)
      void cacheCards([c])
      return c
    } catch (e) {
      const fuzzy = `${SCRYFALL}/cards/named?fuzzy=${encodeURIComponent(name)}`
      const c = await getJson<ScryfallCard>(fuzzy)
      void cacheCards([c])
      return c
    }
  })
}

export async function getCardById(id: string): Promise<ScryfallCard> {
  const local = await getCachedCardById(id)
  if (local) return local
  const url = `${SCRYFALL}/cards/${id}`
  return cached(url, async () => {
    const c = await getJson<ScryfallCard>(url)
    void cacheCards([c])
    return c
  })
}

export async function getRandomCard(q?: string): Promise<ScryfallCard> {
  const params = new URLSearchParams({ _: String(Date.now()) })
  if (q) params.set('q', q)
  const url = `${SCRYFALL}/cards/random?${params}`
  const c = await getJson<ScryfallCard>(url)
  void cacheCards([c])
  return c
}

export interface CollectionResult {
  found: ScryfallCard[]
  notFound: string[]
}

/** Resolve many card names at once (75 per request). Uses the local cache first. */
export async function getCardsByNames(names: string[]): Promise<CollectionResult> {
  const unique = [...new Set(names.map((n) => n.trim()).filter(Boolean))]
  const found: ScryfallCard[] = []
  const missing: string[] = []
  for (const n of unique) {
    const c = await getCachedCardByName(n)
    if (c) found.push(c)
    else missing.push(n)
  }
  const notFound: string[] = []
  for (let i = 0; i < missing.length; i += 75) {
    const chunk = missing.slice(i, i + 75)
    const body = { identifiers: chunk.map((name) => ({ name: name.split(' // ')[0] })) }
    const res = await getJson<{ data: ScryfallCard[]; not_found: { name: string }[] }>(`${SCRYFALL}/cards/collection`, {
      method: 'POST',
      body: JSON.stringify(body),
      headers: { 'Content-Type': 'application/json' },
    })
    found.push(...res.data)
    void cacheCards(res.data)
    notFound.push(...res.not_found.map((x) => x.name))
  }
  return { found, notFound }
}

export type CardIdentifier = { id: string } | { name: string; set?: string } | { set: string; collector_number: string }

export interface IdentifierResult {
  /** same order as the input; undefined = not found */
  cards: (ScryfallCard | undefined)[]
}

/** Every name a printing can be listed under: oracle name, faces, flavor (UB) and printed (foreign) names. */
export function cardNameVariants(c: ScryfallCard): string[] {
  const faces = (c.card_faces ?? []) as { name: string; flavor_name?: string; printed_name?: string }[]
  // Moxfield & co. write double-faced flavor names as "Front / Back" (e.g. "African Swallow / European Swallow")
  const joined = (k: 'flavor_name' | 'printed_name') => (faces.length > 1 && faces.every((f) => f[k]) ? faces.map((f) => f[k]).flatMap((_, i, a) => (i ? [] : [a.join(' / '), a.join(' // ')])) : [])
  return [c.name, c.name.split(' // ')[0], c.name.replace(' // ', ' / '), c.flavor_name, c.printed_name, ...faces.flatMap((f) => [f.name, f.flavor_name, f.printed_name]), ...joined('flavor_name'), ...joined('printed_name')].filter((x): x is string => !!x)
}

function identMatches(c: ScryfallCard, ident: CardIdentifier): boolean {
  if ('id' in ident) return c.id === ident.id
  if ('collector_number' in ident) return c.set === ident.set.toLowerCase() && c.collector_number.toLowerCase() === ident.collector_number.toLowerCase()
  const n = ident.name.toLowerCase()
  const names = cardNameVariants(c).map((x) => x.toLowerCase())
  return names.includes(n) && (!ident.set || c.set === ident.set.toLowerCase())
}

/**
 * Resolve exact printings (set + collector number), ids or names via /cards/collection
 * (75 per request). Results keep the input order.
 */
export async function getCardsByIdentifiers(idents: CardIdentifier[], onProgress?: (done: number, total: number) => void): Promise<IdentifierResult> {
  const cards: (ScryfallCard | undefined)[] = new Array(idents.length).fill(undefined)
  const todo: number[] = []
  for (let i = 0; i < idents.length; i++) {
    const ident = idents[i]
    if ('id' in ident) {
      const c = await getCachedCardById(ident.id)
      if (c) {
        cards[i] = c
        continue
      }
    }
    todo.push(i)
  }
  // de-duplicate identical identifiers
  const keyOf = (x: CardIdentifier) => JSON.stringify(x).toLowerCase()
  const uniq = new Map<string, CardIdentifier>()
  for (const i of todo) uniq.set(keyOf(idents[i]), idents[i])
  const list = [...uniq.values()]
  const resolved = new Map<string, ScryfallCard>()
  for (let i = 0; i < list.length; i += 75) {
    const chunk = list.slice(i, i + 75).map((x) => ('name' in x && !('collector_number' in x) ? { ...x, name: x.name.split(' // ')[0] } : x))
    const res = await getJson<{ data: ScryfallCard[] }>(`${SCRYFALL}/cards/collection`, {
      method: 'POST',
      body: JSON.stringify({ identifiers: chunk }),
      headers: { 'Content-Type': 'application/json' },
    })
    void cacheCards(res.data)
    for (const ident of list.slice(i, i + 75)) {
      const c = res.data.find((d) => identMatches(d, ident))
      if (c) resolved.set(keyOf(ident), c)
    }
    onProgress?.(Math.min(list.length, i + 75), list.length)
  }
  for (const i of todo) cards[i] = resolved.get(keyOf(idents[i]))
  return { cards }
}

export async function getCardsByIds(ids: string[]): Promise<ScryfallCard[]> {
  const out: ScryfallCard[] = []
  const missing: string[] = []
  for (const id of [...new Set(ids)]) {
    const c = await getCachedCardById(id)
    if (c) out.push(c)
    else missing.push(id)
  }
  for (let i = 0; i < missing.length; i += 75) {
    const chunk = missing.slice(i, i + 75)
    const res = await getJson<{ data: ScryfallCard[] }>(`${SCRYFALL}/cards/collection`, {
      method: 'POST',
      body: JSON.stringify({ identifiers: chunk.map((id) => ({ id })) }),
      headers: { 'Content-Type': 'application/json' },
    })
    out.push(...res.data)
    void cacheCards(res.data)
  }
  return out
}

/** Scryfall catalog of all creature types ("Elf", "Wolf", …). */
export async function getCreatureTypes(): Promise<string[]> {
  const url = `${SCRYFALL}/catalog/creature-types`
  return cached(url, async () => (await getJson<{ data: string[] }>(url)).data)
}

export async function getSets(): Promise<ScryfallSet[]> {
  const url = `${SCRYFALL}/sets`
  return cached(url, async () => (await getJson<ScryfallList<ScryfallSet>>(url)).data)
}

export async function getSet(code: string): Promise<ScryfallSet> {
  const url = `${SCRYFALL}/sets/${code}`
  return cached(url, () => getJson<ScryfallSet>(url))
}

/** Printings of a card (for art selection). */
export async function getPrints(card: Pick<ScryfallCard, 'oracle_id' | 'name'>): Promise<ScryfallCard[]> {
  const q = card.oracle_id ? `oracleid:${card.oracle_id}` : `!"${card.name}"`
  const res = await searchCards(q, { unique: 'prints', order: 'released' })
  return res.data
}

/** Relevant set types for the "Sets" page. */
export const MAIN_SET_TYPES = new Set(['core', 'expansion', 'commander', 'masters', 'draft_innovation', 'funny', 'starter', 'duel_deck', 'arsenal', 'from_the_vault', 'premium_deck', 'spellbook', 'box', 'alchemy'])

export const RARITY_COLOR: Record<string, string> = {
  common: '#c9ced8',
  uncommon: 'linear-gradient(135deg,#6f8796,#d7eaf5 50%,#6f8796)',
  rare: 'linear-gradient(135deg,#8a6d2e,#f7d27c 50%,#8a6d2e)',
  mythic: 'linear-gradient(135deg,#b0331a,#f7a43b 50%,#b0331a)',
  special: 'linear-gradient(135deg,#5b3a8a,#c7a5f5 50%,#5b3a8a)',
  bonus: 'linear-gradient(135deg,#5b3a8a,#c7a5f5 50%,#5b3a8a)',
}

export const COLOR_NAMES: Record<Color | 'C', string> = { W: 'Weiß', U: 'Blau', B: 'Schwarz', R: 'Rot', G: 'Grün', C: 'Farblos' }

/** Known names for colour combinations (guilds, shards, wedges…). */
export function colorComboName(ci: Color[]): string {
  const key = COLORS.filter((c) => ci.includes(c)).join('')
  const map: Record<string, string> = {
    '': 'Farblos', W: 'Mono-Weiß', U: 'Mono-Blau', B: 'Mono-Schwarz', R: 'Mono-Rot', G: 'Mono-Grün',
    WU: 'Azorius', UB: 'Dimir', BR: 'Rakdos', RG: 'Gruul', WG: 'Selesnya', WB: 'Orzhov', UR: 'Izzet', BG: 'Golgari', WR: 'Boros', UG: 'Simic',
    WUG: 'Bant', WUB: 'Esper', UBR: 'Grixis', BRG: 'Jund', WRG: 'Naya', WBG: 'Abzan', WUR: 'Jeskai', UBG: 'Sultai', WBR: 'Mardu', URG: 'Temur',
    UBRG: 'Glint-Eye (ohne Weiß)', WBRG: 'Dune-Brood (ohne Blau)', WURG: 'Ink-Treader (ohne Schwarz)', WUBG: 'Witch-Maw (ohne Rot)', WUBR: 'Yore-Tiller (ohne Grün)',
    WUBRG: 'Fünffarbig',
  }
  return map[key] ?? key
}
