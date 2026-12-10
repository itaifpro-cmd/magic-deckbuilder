/**
 * Persistent card cache in IndexedDB so decks, games and AI decks load offline and fast.
 * Keys: `id:<scryfall id>` -> card, `name:<lowercase name>` -> scryfall id.
 */
import { createStore, get, getMany, setMany } from 'idb-keyval'
import type { ScryfallCard } from './scryfall'

const hasIdb = typeof indexedDB !== 'undefined'
const store = hasIdb ? createStore('manaforge-cards', 'cards') : undefined
const mem = new Map<string, ScryfallCard>()
const nameIdx = new Map<string, string>()

function nameKeys(c: ScryfallCard): string[] {
  const keys = [c.name.toLowerCase()]
  if (c.card_faces?.length) keys.push(c.card_faces[0].name.toLowerCase())
  if (c.printed_name) keys.push(c.printed_name.toLowerCase())
  return keys
}

export async function cacheCards(cards: ScryfallCard[]): Promise<void> {
  const entries: [string, unknown][] = []
  for (const c of cards) {
    if (!c?.id) continue
    mem.set(c.id, c)
    entries.push([`id:${c.id}`, c])
    for (const k of nameKeys(c)) {
      // Prefer keeping the first cached printing for a name (stable art choice).
      if (!nameIdx.has(k)) {
        nameIdx.set(k, c.id)
        entries.push([`name:${k}`, c.id])
      }
    }
  }
  if (store && entries.length) {
    try {
      await setMany(entries, store)
    } catch {
      /* quota or private mode – memory cache still works */
    }
  }
}

export async function getCachedCardById(id: string): Promise<ScryfallCard | undefined> {
  const m = mem.get(id)
  if (m) return m
  if (!store) return undefined
  try {
    const c = await get<ScryfallCard>(`id:${id}`, store)
    if (c) mem.set(id, c)
    return c
  } catch {
    return undefined
  }
}

export async function getCachedCardByName(name: string): Promise<ScryfallCard | undefined> {
  const k = name.trim().toLowerCase()
  let id = nameIdx.get(k)
  if (!id && store) {
    try {
      id = await get<string>(`name:${k}`, store)
      if (id) nameIdx.set(k, id)
    } catch {
      return undefined
    }
  }
  return id ? getCachedCardById(id) : undefined
}

export async function getCachedCardsByIds(ids: string[]): Promise<(ScryfallCard | undefined)[]> {
  if (!store) return ids.map((id) => mem.get(id))
  try {
    const res = await getMany<ScryfallCard>(ids.map((id) => `id:${id}`), store)
    res.forEach((c) => c && mem.set(c.id, c))
    return res
  } catch {
    return ids.map((id) => mem.get(id))
  }
}

/** Synchronous lookup (memory only) – handy for render paths. */
export function peekCard(id: string): ScryfallCard | undefined {
  return mem.get(id)
}
