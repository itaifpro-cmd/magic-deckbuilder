/**
 * Other artworks of a card, loaded from Scryfall in batches (one search for many cards):
 *  - "special": prints with a special frame – full art, borderless, showcase, extended art
 *  - "all":     every artwork (for the slideshow)
 *  - "fr:<id>": the card's prints from one franchise (franchise search / advisor)
 *
 * Results are cached for the session, keyed by kind + front-face name.
 */
import { cardImage, searchCards, searchMore, type ScryfallCard, type ScryfallList } from './scryfall'
import { franchiseQuery, getFranchise } from './franchises'

export interface PoolPrint {
  id: string
  name: string
  image?: string
  backImage?: string
  art?: string
  set: string
  setName?: string
  rarity?: string
  /** special frame: full art, borderless, showcase or extended art */
  special?: boolean
  /** illustration id (same artwork in several prints) */
  artId?: string
}

export type PoolKind = 'special' | 'all' | `fr:${string}`

const front = (name: string) => name.split(' // ')[0].trim().toLowerCase()

const results = new Map<string, PoolPrint[]>()
const waiting = new Map<string, { resolve: (v: PoolPrint[]) => void; promise: Promise<PoolPrint[]> }>()
const queued = new Map<PoolKind, Set<string>>()
const timers = new Map<PoolKind, number>()

const BASE = 'game:paper -is:oversized -set_type:memorabilia -set_type:token'
const SPECIAL = '(is:full or border:borderless or frame:showcase or frame:extendedart)'

/** Cards per search and pages read per search (popular cards have 70+ artworks). */
const BATCH: Record<'special' | 'all' | 'fr', { names: number; pages: number }> = {
  special: { names: 15, pages: 2 },
  all: { names: 6, pages: 3 },
  fr: { names: 15, pages: 2 },
}
const MAX_PER_CARD = 40

const kindGroup = (k: PoolKind) => (k.startsWith('fr:') ? 'fr' : (k as 'special' | 'all'))
const cacheKey = (k: PoolKind, name: string) => `${k}|${front(name)}`

/** Already loaded pool (sync), or undefined. */
export function peekPool(kind: PoolKind, name: string): PoolPrint[] | undefined {
  return results.get(cacheKey(kind, name))
}

/** Prints of `name` of the given kind (batched with other requests made in the same moment). */
export function loadPool(kind: PoolKind, name: string): Promise<PoolPrint[]> {
  const key = cacheKey(kind, name)
  const hit = results.get(key)
  if (hit) return Promise.resolve(hit)
  const w = waiting.get(key)
  if (w) return w.promise
  let resolve!: (v: PoolPrint[]) => void
  const promise = new Promise<PoolPrint[]>((r) => (resolve = r))
  waiting.set(key, { resolve, promise })
  enqueue(kind, front(name))
  return promise
}

function enqueue(kind: PoolKind, name: string) {
  let set = queued.get(kind)
  if (!set) queued.set(kind, (set = new Set()))
  set.add(name)
  if (!timers.has(kind)) timers.set(kind, window.setTimeout(() => flush(kind), 60))
}

function flush(kind: PoolKind) {
  timers.delete(kind)
  const names = [...(queued.get(kind) ?? [])]
  queued.delete(kind)
  const size = BATCH[kindGroup(kind)].names
  for (let i = 0; i < names.length; i += size) void runBatch(kind, names.slice(i, i + size))
}

function settle(kind: PoolKind, name: string, list: PoolPrint[]) {
  const key = cacheKey(kind, name)
  results.set(key, list)
  waiting.get(key)?.resolve(list)
  waiting.delete(key)
}

export function poolQuery(kind: PoolKind, names: string[]): string | null {
  const clause = `(${names.map((n) => `!"${n.replace(/"/g, '')}"`).join(' or ')})`
  if (kind === 'special') return `${clause} ${SPECIAL} ${BASE}`
  if (kind === 'all') return `${clause} ${BASE}`
  const f = getFranchise(kind.slice(3))
  return f ? `${clause} ${franchiseQuery(f)} game:paper` : null
}

async function runBatch(kind: PoolKind, names: string[]) {
  const q = poolQuery(kind, names)
  const found = new Map<string, ScryfallCard[]>()
  let more = false
  if (q) {
    try {
      const unique = kind === 'all' ? 'art' : 'prints'
      let page: ScryfallList<ScryfallCard> = await searchCards(q, { unique, order: 'released', dir: kind.startsWith('fr:') ? 'asc' : 'desc' })
      for (let n = 1; ; n++) {
        for (const c of page.data) {
          if (c.layout === 'reversible_card' || c.layout === 'art_series') continue
          const k = front(c.name)
          const l = found.get(k) ?? []
          if (l.length < MAX_PER_CARD) l.push(c)
          found.set(k, l)
        }
        if (!page.has_more || !page.next_page || n >= BATCH[kindGroup(kind)].pages) {
          more = page.has_more
          break
        }
        page = await searchMore(page.next_page)
      }
    } catch {
      /* network / rate limit: treat as "nothing found" for this session */
    }
  }
  for (const name of names) {
    const list = found.get(name)
    // cut off by another card's many artworks → ask again on its own
    if (!list && more && names.length > 1) {
      enqueue(kind, name)
      continue
    }
    settle(kind, name, toPool(kind, list ?? []))
  }
}

/** Full art, borderless, showcase or extended art. */
export function isSpecial(c: Pick<ScryfallCard, 'full_art' | 'border_color' | 'frame_effects'>): boolean {
  return !!c.full_art || c.border_color === 'borderless' || !!c.frame_effects?.some((e) => e === 'showcase' || e === 'extendedart')
}

const price = (c: ScryfallCard) => Math.max(...[c.prices?.usd, c.prices?.usd_foil, c.prices?.eur, c.prices?.eur_foil].map((p) => Number(p ?? 0)))

function toPool(kind: PoolKind, cards: ScryfallCard[]): PoolPrint[] {
  let list = cards
  if (kind === 'special') {
    // most sought-after first (price is a fair hint for a popular look), one print per artwork
    list = [...cards].sort((a, b) => price(b) - price(a))
    const seen = new Set<string>()
    list = list.filter((c) => {
      const art = c.illustration_id ?? (c.card_faces?.[0] as { illustration_id?: string } | undefined)?.illustration_id ?? c.id
      if (seen.has(art)) return false
      seen.add(art)
      return true
    })
  } else if (kind.startsWith('fr:')) {
    // the regular franchise print before promos
    list = [...cards].sort((a, b) => Number(!!a.promo) - Number(!!b.promo))
  }
  return list
    .map((c) => ({
      id: c.id,
      name: c.name,
      image: cardImage(c, 'normal'),
      backImage: c.card_faces?.[1]?.image_uris ? cardImage(c, 'normal', 1) : undefined,
      art: cardImage(c, 'art_crop'),
      set: c.set,
      setName: c.set_name,
      rarity: c.rarity,
      special: isSpecial(c),
      artId: c.illustration_id ?? (c.card_faces?.[0] as { illustration_id?: string } | undefined)?.illustration_id ?? c.id,
    }))
    .filter((p) => p.image)
}
