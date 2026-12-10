import { create } from 'zustand'
import type { ScryfallCard } from '@/lib/scryfall'

/** Global UI state: card detail modal + command palette. */
interface UiState {
  /** Card shown in the global card detail modal (object or name to fetch) */
  cardDetail: ScryfallCard | { name: string; id?: string } | null
  openCard: (c: ScryfallCard | { name: string; id?: string }) => void
  closeCard: () => void
  paletteOpen: boolean
  setPalette: (v: boolean) => void
}

export const useUi = create<UiState>((set) => ({
  cardDetail: null,
  openCard: (c) => set({ cardDetail: c }),
  closeCard: () => set({ cardDetail: null }),
  paletteOpen: false,
  setPalette: (v) => set({ paletteOpen: v }),
}))
