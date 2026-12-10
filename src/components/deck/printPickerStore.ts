import { create } from 'zustand'
import type { Board } from '@/store/deckCard'

export interface PrintPickerTarget {
  deckId: string
  board: Board
  /** card name (all variants with this name on the board are shown) */
  name: string
  /** preselected variant (print id) */
  printId?: string
  /** start in "add another version" mode */
  addMode?: boolean
  /** Browse only (no deck): clicking a print toggles it as favourite */
  browse?: boolean
  /** oracle id when browsing without a deck entry */
  oracleId?: string
}

interface PickerState {
  target: PrintPickerTarget | null
  open: (t: PrintPickerTarget) => void
  close: () => void
}

/** Global print picker (mounted once in App). */
export const usePrintPicker = create<PickerState>((set) => ({
  target: null,
  open: (t) => set({ target: t }),
  close: () => set({ target: null }),
}))
