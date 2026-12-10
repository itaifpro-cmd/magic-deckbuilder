/**
 * Commander precons from EDHREC (json.edhrec.com, CORS *):
 * - index: every precon grouped by product, newest first
 * - detail: exact decklist (set + collector number), upgrade suggestions, alternative commanders, guides
 * Commander cards are resolved via Scryfall (colours, year, images).
 */
import { getCardsByIdentifiers, imageById, type CardIdentifier, type Color, type ScryfallCard } from './scryfall'
import { edhrecSlug } from './edhrec'
import { franchiseForSet, type Franchise } from './franchises'
import { loadSetMap } from './prints'
import { toDeckCard, type DeckCard } from '@/store/deckCard'

const BASE = 'https://json.edhrec.com/pages'
export const EDHREC_SITE = 'https://edhrec.com'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Raw = any

const memo = new Map<string, Promise<unknown>>()
function getJson<T>(path: string): Promise<T> {
  const url = `${BASE}/${path}`
  const hit = memo.get(url)
  if (hit) return hit as Promise<T>
  const p = fetch(url).then(async (r) => {
    if (!r.ok) throw new Error(r.status === 404 ? 'Precon nicht gefunden' : `EDHREC ${r.status}`)
    return r.json() as Promise<T>
  })
  p.catch(() => memo.delete(url))
  memo.set(url, p)
  return p
}

/** Some EDHREC fields are python-repr strings ("[{'a': 1}]"). */
function parseMaybe<T>(v: unknown, fallback: T): T {
  if (v == null) return fallback
  if (typeof v === 'string') {
    try {
      return JSON.parse(v.replace(/'/g, '"').replace(/\bNone\b/g, 'null').replace(/\bTrue\b/g, 'true').replace(/\bFalse\b/g, 'false')) as T
    } catch {
      return fallback
    }
  }
  return v as T
}

// ------------------------------------------------------------------ index

export type PreconKind = 'commander' | 'secret-lair' | 'starter' | 'online'

export const PRECON_KIND_LABEL: Record<PreconKind, string> = {
  commander: 'Commander-Decks',
  'secret-lair': 'Secret Lair',
  starter: 'Starter-Decks',
  online: 'Magic Online',
}

export interface PreconCommanderRef {
  name: string
  id: string
  set?: string
  collector?: string
}

export interface PreconSummary {
  slug: string
  deckName: string
  product: string
  productTag: string
  kind: PreconKind
  commanders: PreconCommanderRef[]
  /** box / deck art (cloudflare.edhrec.com) */
  image?: string
  set?: string
  /** order in EDHREC's list (0 = newest) */
  order: number
}

export interface PreconProduct {
  header: string
  tag: string
  kind: PreconKind
  set?: string
  decks: PreconSummary[]
}

function kindOf(header: string): PreconKind {
  if (/^secret lair/i.test(header)) return 'secret-lair'
  if (/starter/i.test(header)) return 'starter'
  if (/magic online/i.test(header)) return 'online'
  return 'commander'
}

export const slugFromUrl = (url: string) => url.replace(/^\/precon\//, '').replace(/\/.*$/, '')

export async function getPreconIndex(): Promise<PreconProduct[]> {
  const d: Raw = await getJson('precon.json')
  const lists: Raw[] = parseMaybe(d?.container?.json_dict?.cardlists, [])
  let order = 0
  return lists.map((g) => {
    const header: string = g.header ?? ''
    const kind = kindOf(header)
    const decks: PreconSummary[] = (g.cardviews ?? []).map((cv: Raw) => {
      const cards: Raw[] = parseMaybe(cv.cards, [])
      const seen = new Set<string>()
      const commanders: PreconCommanderRef[] = (cards.length ? cards : [{ name: cv.name, id: cv.id, set: cv.set, collector_number: cv.collector_number }])
        .filter((c) => c?.id && !seen.has(c.id) && seen.add(c.id))
        .map((c) => ({ name: c.name, id: c.id, set: c.set ?? undefined, collector: c.collector_number ?? undefined }))
      return {
        slug: slugFromUrl(cv.url ?? ''),
        deckName: cv.label ?? cv.name,
        product: header,
        productTag: g.tag ?? '',
        kind,
        commanders,
        image: cv.precon_image || undefined,
        set: cv.set ?? commanders[0]?.set ?? undefined,
        order: order++,
      }
    })
    const set = decks.map((x) => x.set).find(Boolean)
    return { header, tag: g.tag ?? '', kind, set, decks }
  })
}

/** Scryfall data for every commander of the index (colours, release year, type line). */
export interface PreconMeta {
  colors: Color[]
  year?: number
  released?: string
  franchise?: Franchise
}

export async function getPreconMeta(products: PreconProduct[]): Promise<Map<string, PreconMeta>> {
  const decks = products.flatMap((p) => p.decks)
  const ids = [...new Set(decks.flatMap((d) => d.commanders.map((c) => c.id)))]
  const [{ cards }, sets] = await Promise.all([getCardsByIdentifiers(ids.map((id) => ({ id }))), loadSetMap().catch(() => undefined)])
  const byId = new Map<string, ScryfallCard>()
  cards.forEach((c) => c && byId.set(c.id, c))
  const out = new Map<string, PreconMeta>()
  for (const d of decks) {
    const cs = d.commanders.map((c) => byId.get(c.id)).filter((c): c is ScryfallCard => !!c)
    const colors = new Set<Color>()
    cs.forEach((c) => c.color_identity.forEach((x) => colors.add(x)))
    const released = cs.map((c) => c.released_at).sort()[0]
    const code = d.set ?? cs[0]?.set
    const parent = code ? sets?.get(code)?.parent_set_code : undefined
    out.set(d.slug, {
      colors: (['W', 'U', 'B', 'R', 'G'] as Color[]).filter((c) => colors.has(c)),
      released,
      year: released ? Number(released.slice(0, 4)) : undefined,
      franchise: code ? franchiseForSet(code, parent) ?? (cs[0] ? franchiseForSet(cs[0].set) : undefined) : undefined,
    })
  }
  return out
}

export const commanderImage = (c: PreconCommanderRef) => imageById(c.id, 'normal')
export const commanderArt = (c: PreconCommanderRef) => imageById(c.id, 'art_crop')

// ------------------------------------------------------------------ detail

export interface PreconLine {
  name: string
  qty: number
  set?: string
  collector?: string
  /** EDHREC type header (Creature, Land …) */
  type: string
}

export interface PreconSuggestion {
  name: string
  id?: string
  set?: string
  collector?: string
  /** share of decks running it (0–1) */
  inclusion?: number
  synergy?: number
  /** share of decks that cut it (0–1) */
  unpopularity?: number
  decks?: number
}

export interface PreconSuggestionList {
  header: string
  tag: string
  cards: PreconSuggestion[]
}

export interface PreconArticle {
  title: string
  href: string
  date?: string
  author?: string
  excerpt?: string
  image?: string
}

export interface PreconAltCommander {
  name: string
  count: number
  slug: string
  main: boolean
}

export interface PreconDetail {
  slug: string
  name: string
  header: string
  product: string
  image?: string
  description: string
  commanders: PreconLine[]
  cards: PreconLine[]
  lists: PreconSuggestionList[]
  articles: PreconArticle[]
  altCommanders: PreconAltCommander[]
  url: string
}

function opsToText(desc: unknown): string {
  const d = parseMaybe<Raw>(desc, null)
  if (!d) return ''
  if (typeof d === 'string') return d
  const ops: Raw[] = d.ops ?? []
  return ops
    .map((o) => (typeof o.insert === 'string' ? o.insert : o.insert?.['card-link'] ?? ''))
    .join('')
    .trim()
}

export async function getPrecon(slug: string): Promise<PreconDetail> {
  const d: Raw = await getJson(`precon/${slug}.json`)
  const deck: Raw = parseMaybe(d.deck, {})
  const line = (type: string) => (l: Raw): PreconLine => ({ name: l[0], qty: Number(l[1]) || 1, set: l[2] || undefined, collector: l[3] != null ? String(l[3]) : undefined, type })
  const cmdV2: Raw[] = parseMaybe(deck.commander_v2, [])
  const commanders = cmdV2.length ? cmdV2.map(line('Commander')) : parseMaybe<string[]>(deck.commander, []).map((n) => ({ name: n, qty: 1, type: 'Commander' }))
  const cardsByType: Record<string, Raw[]> = parseMaybe(deck.cards, {})
  const cards = Object.entries(cardsByType).flatMap(([type, list]) => (list ?? []).map(line(type)))
  const lists: PreconSuggestionList[] = parseMaybe<Raw[]>(d?.container?.json_dict?.cardlists, []).map((l) => ({
    header: l.header,
    tag: l.tag,
    cards: (l.cardviews ?? []).map((c: Raw) => ({
      name: c.name,
      id: c.id,
      set: c.set ?? undefined,
      collector: c.collector_number ?? undefined,
      inclusion: c.potential_decks ? c.num_decks / c.potential_decks : undefined,
      synergy: typeof c.synergy === 'number' ? c.synergy : undefined,
      unpopularity: typeof c.unpopularity === 'number' ? c.unpopularity : undefined,
      decks: c.num_decks,
    })),
  }))
  const panels: Raw = parseMaybe(d.panels, {})
  const articles: PreconArticle[] = parseMaybe<Raw[]>(panels.articles, []).map((a) => ({
    title: a.value,
    href: a.href,
    date: a.date,
    author: a.author?.name,
    excerpt: a.excerpt,
    image: a.media,
  }))
  const counts: Raw[] = parseMaybe(d.precon_commander_counts, [])
  const mainHref = `/precon/${slug}`
  const altCommanders: PreconAltCommander[] = counts.map((c) => ({
    name: c.value,
    count: Number(c.count) || 0,
    slug: edhrecSlug(c.value.split(' // ')[0]),
    main: c.href === mainHref,
  }))
  const header: string = d.header ?? deck.name ?? slug
  return {
    slug,
    name: deck.name ?? header,
    header,
    product: header.includes(' - ') ? header.split(' - ').slice(1).join(' - ') : '',
    image: d.precon_image || undefined,
    description: opsToText(d.description),
    commanders,
    cards,
    lists,
    articles,
    altCommanders,
    url: `${EDHREC_SITE}/precon/${slug}`,
  }
}

// ------------------------------------------------------------------ exact printings

const norm = (n: string) => n.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()
function nameFits(c: ScryfallCard, name: string) {
  const n = norm(name)
  return [c.name, c.name.split(' // ')[0], ...(c.card_faces ?? []).map((f) => f.name)].some((x) => norm(x) === n || norm(x) === n.split(' // ')[0])
}

export interface ResolvedPrecon {
  commanders: DeckCard[]
  cards: DeckCard[]
  notFound: string[]
}

/** Resolve every line to its exact printing (set + collector number), falling back to the name. */
export async function resolvePrecon(p: PreconDetail, onProgress?: (done: number, total: number) => void): Promise<ResolvedPrecon> {
  const lines = [...p.commanders, ...p.cards]
  const idents: CardIdentifier[] = lines.map((l) => (l.set && l.collector ? { set: l.set, collector_number: l.collector } : { name: l.name }))
  const { cards } = await getCardsByIdentifiers(idents, onProgress)
  const result: (ScryfallCard | undefined)[] = cards.map((c, i) => (c && nameFits(c, lines[i].name) ? c : undefined))
  const retry = result.map((c, i) => (c ? -1 : i)).filter((i) => i >= 0)
  if (retry.length) {
    const res = await getCardsByIdentifiers(retry.map((i) => ({ name: lines[i].name })))
    res.cards.forEach((c, k) => c && (result[retry[k]] = c))
  }
  const out: ResolvedPrecon = { commanders: [], cards: [], notFound: [] }
  lines.forEach((l, i) => {
    const c = result[i]
    if (!c) return void out.notFound.push(`${l.qty} ${l.name}${l.set ? ` (${l.set.toUpperCase()}) ${l.collector ?? ''}` : ''}`)
    const dc = toDeckCard(c, l.qty)
    const target = i < p.commanders.length ? out.commanders : out.cards
    const j = target.findIndex((x) => x.id === dc.id)
    if (j >= 0) target[j] = { ...target[j], qty: target[j].qty + dc.qty }
    else target.push(dc)
  })
  out.commanders = out.commanders.map((c) => ({ ...c, qty: 1 }))
  return out
}
