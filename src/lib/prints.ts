/**
 * All printings of a card (for the print picker, quick switching and franchise conversion).
 */
import { getSets, searchCards, searchMore, type ScryfallCard, type ScryfallSet } from './scryfall'
import { franchiseForSet, franchiseQuery, type Franchise } from './franchises'

const printCache = new Map<string, Promise<ScryfallCard[]>>()

function printsKey(c: { oracle_id?: string; oracleId?: string; name: string }) {
  return c.oracle_id ?? c.oracleId ?? `name:${c.name.toLowerCase()}`
}

/** Every paper + digital printing of a card, newest first (all result pages). */
export function getAllPrints(card: { oracle_id?: string; oracleId?: string; name: string }): Promise<ScryfallCard[]> {
  const key = printsKey(card)
  const hit = printCache.get(key)
  if (hit) return hit
  const oid = card.oracle_id ?? card.oracleId
  const q = oid ? `oracleid:${oid}` : `!"${card.name.split(' // ')[0]}"`
  const p = (async () => {
    const first = await searchCards(q, { unique: 'prints', order: 'released', dir: 'desc', includeVariations: true })
    const all = [...first.data]
    let next = first.has_more ? first.next_page : undefined
    let guard = 0
    while (next && guard++ < 30) {
      const page = await searchMore(next)
      all.push(...page.data)
      next = page.has_more ? page.next_page : undefined
    }
    return all
  })()
  p.catch(() => printCache.delete(key))
  printCache.set(key, p)
  return p
}

/** Synchronously peek cached prints (resolved) – used for in-place cycling. */
const resolved = new Map<string, ScryfallCard[]>()
export function peekPrints(card: { oracle_id?: string; oracleId?: string; name: string }): ScryfallCard[] | undefined {
  return resolved.get(printsKey(card))
}
export async function loadPrints(card: { oracle_id?: string; oracleId?: string; name: string }): Promise<ScryfallCard[]> {
  const list = await getAllPrints(card)
  resolved.set(printsKey(card), list)
  return list
}

// ------------------------------------------------------------------ sets / franchise mapping

let setMap: Map<string, ScryfallSet> | undefined
let setMapPromise: Promise<Map<string, ScryfallSet>> | undefined

export function loadSetMap(): Promise<Map<string, ScryfallSet>> {
  if (setMap) return Promise.resolve(setMap)
  if (!setMapPromise) {
    setMapPromise = getSets().then((sets) => {
      setMap = new Map(sets.map((s) => [s.code, s]))
      return setMap
    })
    setMapPromise.catch(() => (setMapPromise = undefined))
  }
  return setMapPromise
}

export function peekSet(code: string): ScryfallSet | undefined {
  return setMap?.get(code)
}

export function franchiseOfCard(c: Pick<ScryfallCard, 'set' | 'collector_number'>): Franchise | undefined {
  const parent = setMap?.get(c.set)?.parent_set_code
  return franchiseForSet(c.set, parent, c.collector_number)
}

// ------------------------------------------------------------------ labels

export interface PrintLabel {
  text: string
  tone: 'gold' | 'blue' | 'violet' | 'muted' | 'green'
}

/** Short German labels describing what is special about a printing. */
export function printLabels(c: ScryfallCard): PrintLabel[] {
  const out: PrintLabel[] = []
  const fx = c.frame_effects ?? []
  if (c.border_color === 'borderless') out.push({ text: 'Randlos', tone: 'gold' })
  if (fx.includes('showcase')) out.push({ text: 'Showcase', tone: 'violet' })
  if (fx.includes('extendedart')) out.push({ text: 'Extended Art', tone: 'blue' })
  if (c.full_art) out.push({ text: 'Full Art', tone: 'blue' })
  if (fx.includes('etched') || c.finishes?.includes('etched')) out.push({ text: 'Etched', tone: 'muted' })
  if (fx.includes('inverted')) out.push({ text: 'Inverted', tone: 'muted' })
  if (c.frame === '1993' || c.frame === '1997') out.push({ text: 'Alter Rahmen', tone: 'muted' })
  if (c.frame === 'future') out.push({ text: 'Future-Rahmen', tone: 'muted' })
  if (c.textless) out.push({ text: 'Textlos', tone: 'muted' })
  if (c.promo) {
    const pt = c.promo_types ?? []
    out.push({ text: pt.includes('serialized') ? 'Serialisiert' : pt.includes('prerelease') ? 'Prerelease' : pt.includes('stamped') ? 'Promo (Stempel)' : 'Promo', tone: 'green' })
  }
  if (c.finishes && c.finishes.length && !c.finishes.includes('nonfoil')) out.push({ text: 'nur Foil', tone: 'gold' })
  if (c.digital) out.push({ text: 'Digital', tone: 'muted' })
  if (c.lang && c.lang !== 'en') out.push({ text: c.lang.toUpperCase(), tone: 'muted' })
  return out
}

export function printYear(c: ScryfallCard): string {
  return c.released_at?.slice(0, 4) ?? ''
}

/** Keep one printing per artwork (favourite first, else newest). */
export function dedupeArtworks(list: ScryfallCard[], isFav: (id: string) => boolean): ScryfallCard[] {
  const seen = new Map<string, ScryfallCard>()
  const order: string[] = []
  for (const c of list) {
    const k = c.illustration_id ?? c.card_faces?.[0]?.image_uris?.art_crop ?? c.id
    const prev = seen.get(k)
    if (!prev) {
      seen.set(k, c)
      order.push(k)
    } else if (!isFav(prev.id) && isFav(c.id)) {
      seen.set(k, c)
    }
  }
  return order.map((k) => seen.get(k)!)
}

// ------------------------------------------------------------------ franchise conversion

/** For many oracle ids at once: their printings matching an extra Scryfall query (batched). */
export async function printsByQuery(oracleIds: string[], extra: string, onProgress?: (done: number, total: number) => void): Promise<Map<string, ScryfallCard[]>> {
  const out = new Map<string, ScryfallCard[]>()
  const ids = [...new Set(oracleIds.filter(Boolean))]
  const BATCH = 18
  for (let i = 0; i < ids.length; i += BATCH) {
    const chunk = ids.slice(i, i + BATCH)
    const q = `(${chunk.map((id) => `oracleid:${id}`).join(' or ')}) ${extra}`
    try {
      let res = await searchCards(q, { unique: 'prints', order: 'released', dir: 'desc' })
      const all = [...res.data]
      let guard = 0
      while (res.has_more && res.next_page && guard++ < 25) {
        res = await searchMore(res.next_page)
        all.push(...res.data)
      }
      for (const c of all) {
        if (!c.oracle_id) continue
        const arr = out.get(c.oracle_id) ?? []
        arr.push(c)
        out.set(c.oracle_id, arr)
      }
    } catch (e) {
      // Scryfall answers 404 when nothing in the batch matches
      if (!(e instanceof Error && /404|no cards/i.test(e.message))) throw e
    }
    onProgress?.(Math.min(ids.length, i + BATCH), ids.length)
  }
  return out
}

/** For many oracle ids at once: printings within a franchise (batched queries). */
export function printsInFranchise(oracleIds: string[], f: Franchise, onProgress?: (done: number, total: number) => void): Promise<Map<string, ScryfallCard[]>> {
  return printsByQuery(oracleIds, franchiseQuery(f), onProgress)
}
