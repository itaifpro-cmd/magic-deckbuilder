/**
 * Representative artwork (art_crop) for sets and for named cards – batched, throttled and cached so
 * image-rich overviews never storm Scryfall:
 *  - set art: one search per ≤20 sets `(e:a or e:b …) not:reprint -t:basic`, EDHREC order; the best
 *    candidate per set wins (mythic/rare, creatures/legends, commanders in commander sets; no lands).
 *    Sets missing from that page (reprint-only sets, page cap) get a second round without `not:reprint`.
 *    Still missing: child sets (tokens, art series, promos …) take the art of their parent set, the
 *    rest get one query of their own – so every set that has any card gets a picture.
 *  - card art: `/cards/collection` (75 names per request).
 * Requests are collected for ~60 ms so all tiles that become visible together share one request.
 * Cache: memory + localStorage (`mf-cache-art-sets`, `mf-cache-art-cards`); "no art" expires after a day
 * (future sets get previews), found art after 60 days.
 */
import { useEffect, useSyncExternalStore } from 'react'
import { getCardsByNames, searchCards, type ScryfallCard } from './scryfall'
import { loadSetMap } from './prints'

export interface Artwork {
  /** art_crop url */
  art: string
  /** card the art is from */
  name: string
  artist?: string
  id: string
}

type Entry = { a: Artwork | null; t: number }
const DAY = 86_400_000
const TTL_FOUND = 60 * DAY
const TTL_NONE = DAY
const SET_KEY = 'mf-cache-art-sets-v2'
const CARD_KEY = 'mf-cache-art-cards'

function load(key: string): Map<string, Entry> {
  try {
    const raw = JSON.parse(localStorage.getItem(key) ?? '{}') as Record<string, Entry>
    const now = Date.now()
    return new Map(Object.entries(raw).filter(([, e]) => now - e.t < (e.a ? TTL_FOUND : TTL_NONE)))
  } catch {
    return new Map()
  }
}
let saveTimer: ReturnType<typeof setTimeout> | undefined
function persistSoon() {
  clearTimeout(saveTimer)
  saveTimer = setTimeout(() => {
    try {
      localStorage.setItem(SET_KEY, JSON.stringify(Object.fromEntries(sets.cache)))
      localStorage.setItem(CARD_KEY, JSON.stringify(Object.fromEntries(cards.cache)))
    } catch {
      /* quota – memory cache still works */
    }
  }, 400)
}

/** A keyed batch loader with subscriptions (one per kind). */
function makeLoader(storageKey: string, resolve: (keys: string[]) => Promise<Map<string, Artwork | null>>, batchSize: number) {
  const cache = load(storageKey)
  const pending = new Set<string>()
  const inflight = new Set<string>()
  const listeners = new Map<string, Set<() => void>>()
  let timer: ReturnType<typeof setTimeout> | undefined
  let running = Promise.resolve()

  const notify = (k: string) => listeners.get(k)?.forEach((l) => l())
  const flush = () => {
    timer = undefined
    const keys = [...pending]
    pending.clear()
    keys.forEach((k) => inflight.add(k))
    for (let i = 0; i < keys.length; i += batchSize) {
      const chunk = keys.slice(i, i + batchSize)
      running = running.then(async () => {
        let res = new Map<string, Artwork | null>()
        try {
          res = await resolve(chunk)
        } catch {
          /* offline / API error – leave uncached so a later visit retries */
        }
        const t = Date.now()
        for (const k of chunk) {
          inflight.delete(k)
          if (res.has(k)) cache.set(k, { a: res.get(k) ?? null, t })
          notify(k)
        }
        persistSoon()
      })
    }
  }
  return {
    cache,
    request(k: string) {
      if (!k || cache.has(k) || inflight.has(k) || pending.has(k)) return
      pending.add(k)
      timer ??= setTimeout(flush, 60)
    },
    subscribe(k: string, l: () => void) {
      let s = listeners.get(k)
      if (!s) listeners.set(k, (s = new Set()))
      s.add(l)
      return () => s!.delete(l)
    },
    /** undefined = not loaded yet, null = no art available */
    get(k: string): Artwork | null | undefined {
      return cache.get(k)?.a
    },
  }
}

function artOf(c: ScryfallCard): Artwork | null {
  const art = c.image_uris?.art_crop ?? c.card_faces?.[0]?.image_uris?.art_crop
  return art ? { art, name: c.name, artist: c.artist, id: c.id } : null
}

const RARITY: Record<string, number> = { mythic: 3, rare: 2, special: 2, uncommon: 1, common: 0 }
function score(c: ScryfallCard, idx: number): number {
  const t = c.type_line ?? c.card_faces?.[0]?.type_line ?? ''
  let s = (RARITY[c.rarity] ?? 0) * 2 - idx * 0.15
  if (/Creature|Planeswalker/.test(t)) s += 2
  if (/Legendary/.test(t)) s += 1
  if (/Legendary.*Creature/.test(t) && /commander/i.test(c.set_type ?? '')) s += 3
  if (/Land/.test(t)) s -= 3
  if (/Token|Emblem|Card/.test(t) && !/Creature/.test(t)) s -= 1
  return s
}

async function pickForSets(codes: string[], extraQuery: string): Promise<Map<string, Artwork | null>> {
  const q = `(${codes.map((c) => `e:${c}`).join(' or ')}) ${extraQuery}`.trim()
  const list = await searchCards(q, { order: 'edhrec', unique: 'art', includeExtras: true })
  const best = new Map<string, { s: number; c: ScryfallCard }>()
  const rank = new Map<string, number>()
  list.data.forEach((c) => {
    const code = c.set.toLowerCase()
    if (!artOf(c)) return
    const i = rank.get(code) ?? 0
    rank.set(code, i + 1)
    const s = score(c, i)
    const prev = best.get(code)
    if (!prev || s > prev.s) best.set(code, { s, c })
  })
  const out = new Map<string, Artwork | null>()
  best.forEach((v, k) => out.set(k, artOf(v.c)))
  return out
}

const sets = makeLoader(
  SET_KEY,
  async (codes) => {
    const out = await pickForSets(codes, 'not:reprint -t:basic')
    let missing = codes.filter((c) => !out.has(c))
    if (missing.length) (await pickForSets(missing, '-t:basic')).forEach((v, k) => out.set(k, v))
    missing = codes.filter((c) => !out.has(c))
    if (missing.length) {
      // child sets (tokens, art series, promos, commander decks …): the parent set's art
      const setMap = await loadSetMap().catch(() => undefined)
      const parentOf = new Map(missing.map((c) => [c, setMap?.get(c)?.parent_set_code?.toLowerCase()] as const).filter((x): x is [string, string] => !!x[1]))
      const parents = [...new Set(parentOf.values())].filter((p) => !out.has(p) && !sets.cache.get(p)?.a)
      const parentArt = new Map<string, Artwork | null>()
      for (const p of [...new Set(parentOf.values())]) {
        const a = out.get(p) ?? sets.cache.get(p)?.a
        if (a) parentArt.set(p, a)
      }
      if (parents.length) (await pickForSets(parents, '-t:basic').catch(() => new Map<string, Artwork | null>())).forEach((v, k) => v && parentArt.set(k, v))
      for (const [c, p] of parentOf) {
        const a = parentArt.get(p)
        if (a) out.set(c, a)
      }
      // the rest: one query per set, any card
      for (const c of codes.filter((x) => !out.has(x))) {
        const r = await pickForSets([c], '').catch(() => new Map<string, Artwork | null>())
        out.set(c, r.get(c) ?? null)
      }
    }
    for (const c of codes) if (!out.has(c)) out.set(c, null)
    return out
  },
  20,
)

const cards = makeLoader(
  CARD_KEY,
  async (names) => {
    const { found } = await getCardsByNames(names)
    const out = new Map<string, Artwork | null>()
    const byName = new Map(found.map((c) => [c.name.toLowerCase(), c]))
    found.forEach((c) => c.card_faces?.[0] && byName.set(c.card_faces[0].name.toLowerCase(), c))
    for (const n of names) {
      const c = byName.get(n.toLowerCase()) ?? byName.get(n.split(' // ')[0].toLowerCase())
      out.set(n, c ? artOf(c) : null)
    }
    return out
  },
  75,
)

function useArt(loader: typeof sets, key: string | undefined, enabled: boolean): Artwork | null | undefined {
  const k = key ?? ''
  const art = useSyncExternalStore(
    (l) => loader.subscribe(k, l),
    () => loader.get(k),
    () => undefined,
  )
  useEffect(() => {
    if (enabled && k) loader.request(k)
  }, [enabled, k, loader])
  return k ? art : null
}

/** Representative art for a set code. `enabled=false` defers the request (e.g. until visible). */
export function useSetArt(code: string | undefined, enabled = true): Artwork | null | undefined {
  return useArt(sets, code?.toLowerCase(), enabled)
}

/** Art crop of a card by (exact) name. */
export function useCardArt(name: string | undefined, enabled = true): Artwork | null | undefined {
  return useArt(cards, name, enabled)
}

/** Warm the set-art cache for a list of codes (one request per 20). */
export function prefetchSetArt(codes: string[]) {
  codes.forEach((c) => sets.request(c.toLowerCase()))
}
