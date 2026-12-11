import { create } from 'zustand'
import type { ScryfallCard } from '@/lib/scryfall'

/** Global UI state: card detail modal + command palette. */
interface UiState {
  /** Card shown in the global card detail modal (object or name to fetch) */
  cardDetail: ScryfallCard | { name: string; id?: string } | null
  openCard: (c: ScryfallCard | { name: string; id?: string }) => void
  closeCard: () => void
  /**
   * The print a card image just showed instead of the one it was given (favourite print). Click
   * handlers often pass on the original card; openCard then opens the print that was on screen.
   */
  shownPrint: { name: string; id: string; at: number } | null
  noteShownPrint: (name: string, id: string) => void
  paletteOpen: boolean
  setPalette: (v: boolean) => void
  /** why the sign-in dialog is open (null = closed) */
  loginReason: string | null
  askLogin: (reason: string) => void
  closeLogin: () => void
}

const front = (n: string) => n.split(' // ')[0].toLowerCase()

export const useUi = create<UiState>((set, get) => ({
  cardDetail: null,
  openCard: (c) => {
    const shown = get().shownPrint
    // only the click that just happened counts (the handler runs right after the image noted it)
    if (shown && Date.now() - shown.at < 1500 && front(shown.name) === front(c.name) && c.id !== shown.id) c = { name: c.name, id: shown.id }
    set({ cardDetail: c, shownPrint: null })
  },
  shownPrint: null,
  noteShownPrint: (name, id) => set({ shownPrint: { name, id, at: Date.now() } }),
  closeCard: () => set({ cardDetail: null }),
  paletteOpen: false,
  setPalette: (v) => set({ paletteOpen: v }),
  loginReason: null,
  askLogin: (reason) => set({ loginReason: reason }),
  closeLogin: () => set({ loginReason: null }),
}))
