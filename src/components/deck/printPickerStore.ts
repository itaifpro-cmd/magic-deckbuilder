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
