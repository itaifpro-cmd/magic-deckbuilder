import { create } from 'zustand'
import { persist } from 'zustand/middleware'

export interface FavCard {
  id: string
  name: string
  image?: string
  art?: string
  addedAt: number
}

interface FavState {
  cards: Record<string, FavCard>
  /** recently viewed card ids (newest first) */
  recent: FavCard[]
  toggle: (c: Omit<FavCard, 'addedAt'>) => void
  isFav: (name: string) => boolean
  pushRecent: (c: Omit<FavCard, 'addedAt'>) => void
}

export const useFavorites = create<FavState>()(
  persist(
    (set, get) => ({
      cards: {},
      recent: [],
      toggle: (c) =>
        set((s) => {
          const next = { ...s.cards }
          if (next[c.name]) delete next[c.name]
          else next[c.name] = { ...c, addedAt: Date.now() }
          return { cards: next }
        }),
      isFav: (name) => !!get().cards[name],
      pushRecent: (c) =>
        set((s) => ({ recent: [{ ...c, addedAt: Date.now() }, ...s.recent.filter((r) => r.name !== c.name)].slice(0, 24) })),
    }),
    { name: 'mf-favorites', version: 1 },
  ),
)
