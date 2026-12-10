/**
 * Favourite printings ("Lieblingsversionen"), keyed by card name.
 * Used to sort the print picker and to pick the printing automatically when a card is added
 * or imported without an explicit print.
 */
import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { ScryfallCard } from '@/lib/scryfall'
import { toDeckCard, type DeckCard } from './deckCard'

export interface FavPrint extends DeckCard {
  addedAt: number
}

interface PrintsState {
  /** name (lowercase) → favourite prints, first = preferred */
  favs: Record<string, FavPrint[]>
  toggle: (card: ScryfallCard | DeckCard) => boolean
  isFav: (printId: string) => boolean
  /** Make a favourite the preferred (first) one */
  makePreferred: (name: string, printId: string) => void
  remove: (name: string, printId: string) => void
  preferred: (name: string) => FavPrint | undefined
  favoritesFor: (name: string) => FavPrint[]
}

const key = (name: string) => name.toLowerCase()

export const usePrints = create<PrintsState>()(
  persist(
    (set, get) => ({
      favs: {},
      toggle: (card) => {
        const dc = (card as ScryfallCard).object === 'card' ? toDeckCard(card as ScryfallCard, 1) : { ...(card as DeckCard), qty: 1 }
        const k = key(dc.name)
        const list = get().favs[k] ?? []
        const exists = list.some((f) => f.id === dc.id)
        const next = exists ? list.filter((f) => f.id !== dc.id) : [...list, { ...dc, category: undefined, foil: undefined, addedAt: Date.now() }]
        set((s) => {
          const favs = { ...s.favs }
          if (next.length) favs[k] = next
          else delete favs[k]
          return { favs }
        })
        return !exists
      },
      isFav: (printId) => Object.values(get().favs).some((l) => l.some((f) => f.id === printId)),
      makePreferred: (name, printId) =>
        set((s) => {
          const list = s.favs[key(name)] ?? []
          const f = list.find((x) => x.id === printId)
          if (!f) return s
          return { favs: { ...s.favs, [key(name)]: [f, ...list.filter((x) => x.id !== printId)] } }
        }),
      remove: (name, printId) =>
        set((s) => {
          const favs = { ...s.favs }
          const list = (favs[key(name)] ?? []).filter((x) => x.id !== printId)
          if (list.length) favs[key(name)] = list
          else delete favs[key(name)]
          return { favs }
        }),
      preferred: (name) => get().favs[key(name)]?.[0] ?? get().favs[key(name.split(' // ')[0])]?.[0],
      favoritesFor: (name) => get().favs[key(name)] ?? [],
    }),
    { name: 'mf-print-favs', version: 1 },
  ),
)

/** Ids of all favourite prints (non-reactive snapshot). */
export function favPrintIds(): Set<string> {
  return new Set(Object.values(usePrints.getState().favs).flatMap((l) => l.map((f) => f.id)))
}

/**
 * Did the player pick this printing (vs. an automatic default)? True for prints marked when picked,
 * favourite prints and imported lists (Moxfield, Archidekt … keep the player's printings) – the last
 * two also cover decks saved before the "chosen" flag existed.
 */
export function isChosenPrint(c: { id: string; chosen?: boolean }, deckSource: string | undefined, favIds: Set<string>): boolean {
  return !!c.chosen || deckSource === 'import' || favIds.has(c.id)
}

/** Reactive set of favourite print ids (for highlighting). */
export function useFavPrintIds(): Set<string> {
  const favs = usePrints((s) => s.favs)
  const ids = new Set<string>()
  for (const l of Object.values(favs)) for (const f of l) ids.add(f.id)
  return ids
}
