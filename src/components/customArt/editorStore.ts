import { create } from 'zustand'
import type { ScryfallCard } from '@/lib/scryfall'
import type { Board } from '@/store/deckCard'
import { NEEDS_ACCOUNT, requireAccount } from '@/lib/account/gate'

export interface CustomArtTarget {
  /** card to build on (full data saves a request) */
  card?: ScryfallCard
  /** or its print id / name */
  cardId?: string
  name?: string
  /** edit an existing artwork */
  artId?: string
  /** picture to start with (drag & drop, paste) */
  file?: Blob
  /** deck entry that gets the artwork on save */
  deck?: { deckId: string; board: Board; printId: string }
}

interface EditorState {
  target: CustomArtTarget | null
  open: (t: CustomArtTarget) => void
  close: () => void
}

/** Global custom artwork editor (mounted once in App, loaded lazily). */
export const useCustomArtEditor = create<EditorState>((set) => ({
  target: null,
  open: (t) => set({ target: t }),
  close: () => set({ target: null }),
}))

export function openCustomArtEditor(t: CustomArtTarget) {
  if (!requireAccount(NEEDS_ACCOUNT.arts)) return
  useCustomArtEditor.getState().open(t)
}

/** First image file of a drag / paste event, if any. */
export function imageFromDataTransfer(dt: DataTransfer | null): File | undefined {
  if (!dt) return undefined
  for (const f of Array.from(dt.files ?? [])) if (f.type.startsWith('image/')) return f
  for (const it of Array.from(dt.items ?? [])) {
    if (it.kind === 'file' && it.type.startsWith('image/')) {
      const f = it.getAsFile()
      if (f) return f
    }
  }
  return undefined
}

export function hasImageDrag(dt: DataTransfer | null) {
  if (!dt) return false
  return Array.from(dt.items ?? []).some((it) => it.kind === 'file' && (it.type.startsWith('image/') || it.type === '')) || Array.from(dt.types ?? []).includes('Files')
}
