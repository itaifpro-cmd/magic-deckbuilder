import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { Board } from '@/store/deckCard'
import type { Deck } from '@/store/decks'
import { useArtCounts, requestArtCount } from '@/lib/artCounts'
import { loadPrints } from '@/lib/prints'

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

/** One stop of the walkthrough ("Alle Karten durchklicken"). */
export interface WalkItem {
  name: string
  board: Board
  printId: string
  oracleId?: string
}

export interface Walk {
  deckId: string
  items: WalkItem[]
  index: number
}

export interface WalkOptions {
  /** include basic lands (they have hundreds of artworks) */
  basics?: boolean
  /** skip cards whose version was already chosen or looked at */
  onlyUnseen?: boolean
}

/** Paused walkthrough of a deck (persisted, so it survives reloads). */
export interface WalkProgress {
  name: string
  board: Board
  index: number
  total: number
  opts: WalkOptions
  at: number
}

interface PickerState {
  target: PrintPickerTarget | null
  walk: Walk | null
  open: (t: PrintPickerTarget) => void
  close: () => void
  /** start (or resume) walking through the given cards */
  startWalk: (deckId: string, items: WalkItem[], index?: number, opts?: WalkOptions) => void
  /** next card with more than one artwork; finishes at the end */
  next: () => void
  prev: () => void
  /** close the walkthrough and remember where it stopped */
  pause: () => void
}

interface ProgressState {
  byDeck: Record<string, WalkProgress>
  set: (deckId: string, p: WalkProgress | null) => void
}

export const useWalkProgress = create<ProgressState>()(
  persist(
    (set) => ({
      byDeck: {},
      set: (deckId, p) =>
        set((s) => {
          const byDeck = { ...s.byDeck }
          if (p) byDeck[deckId] = p
          else delete byDeck[deckId]
          return { byDeck }
        }),
    }),
    { name: 'mf-print-walk', version: 1 },
  ),
)

const isBasic = (typeLine: string) => /\bBasic\b/.test(typeLine)

/** Cards of a deck to walk through: commanders first, then the main deck by name – one stop per card name. */
export function walkItems(deck: Deck, opts: WalkOptions = {}): WalkItem[] {
  const out: WalkItem[] = []
  const seen = new Set<string>()
  const counts = useArtCounts.getState().counts
  const entries = [
    ...deck.commanders.map((card) => ({ board: 'commander' as Board, card })),
    ...[...deck.cards].sort((a, b) => a.name.localeCompare(b.name)).map((card) => ({ board: 'main' as Board, card })),
    ...[...(deck.tokens ?? [])].sort((a, b) => a.name.localeCompare(b.name)).map((card) => ({ board: 'tokens' as Board, card })),
  ]
  for (const { board, card } of entries) {
    // tokens: one stop per token (several different tokens share a name)
    const k = `${board}:${board === 'tokens' ? card.oracleId ?? card.id : card.name.toLowerCase()}`
    if (seen.has(k)) continue
    seen.add(k)
    if (!opts.basics && isBasic(card.typeLine)) continue
    if (opts.onlyUnseen && (card.chosen || card.printSeen)) continue
    // only cards with different artworks (unknown counts stay in and are checked while walking)
    if (card.oracleId && card.oracleId in counts && counts[card.oracleId] <= 1) continue
    out.push({ name: card.name, board, printId: card.id, oracleId: card.oracleId })
  }
  return out
}

/** Does this stop have only one artwork (known)? */
const single = (it: WalkItem) => {
  const counts = useArtCounts.getState().counts
  return !!it.oracleId && it.oracleId in counts && counts[it.oracleId] <= 1
}

function targetOf(deckId: string, it: WalkItem): PrintPickerTarget {
  return { deckId, board: it.board, name: it.name, printId: it.printId, ...(it.board === 'tokens' ? { oracleId: it.oracleId } : {}) }
}

/** warm the print cache for the next stops so the walkthrough feels instant */
function prefetch(walk: Walk) {
  for (const it of walk.items.slice(walk.index + 1, walk.index + 3)) void loadPrints({ oracleId: it.oracleId, name: it.name }).catch(() => undefined)
}

let opts: WalkOptions = {}
let onFinish: ((n: number) => void) | undefined
/** Called when the last card of a walkthrough is done (toast etc. lives in the UI). */
export function onWalkFinished(fn: (n: number) => void) {
  onFinish = fn
}

/** Global print picker (mounted once in App). */
export const usePrintPicker = create<PickerState>((set, get) => ({
  target: null,
  walk: null,
  open: (t) => set({ target: t, walk: null }),
  close: () => {
    if (get().walk) return get().pause()
    set({ target: null })
  },
  startWalk: (deckId, items, index = 0, o = {}) => {
    if (!items.length) return
    opts = o
    items.forEach((it) => requestArtCount(it.oracleId))
    const walk = { deckId, items, index: Math.max(0, Math.min(index, items.length - 1)) }
    set({ walk, target: targetOf(deckId, walk.items[walk.index]) })
    prefetch(walk)
  },
  next: () => {
    const w = get().walk
    if (!w) return
    let i = w.index + 1
    while (i < w.items.length && single(w.items[i])) i++
    if (i >= w.items.length) {
      useWalkProgress.getState().set(w.deckId, null)
      set({ walk: null, target: null })
      onFinish?.(w.items.length)
      return
    }
    const walk = { ...w, index: i }
    set({ walk, target: targetOf(w.deckId, w.items[i]) })
    prefetch(walk)
  },
  prev: () => {
    const w = get().walk
    if (!w || w.index === 0) return
    let i = w.index - 1
    while (i > 0 && single(w.items[i])) i--
    set({ walk: { ...w, index: i }, target: targetOf(w.deckId, w.items[i]) })
  },
  pause: () => {
    const w = get().walk
    if (w) {
      const it = w.items[w.index]
      useWalkProgress.getState().set(w.deckId, { name: it.name, board: it.board, index: w.index, total: w.items.length, opts, at: Date.now() })
    }
    set({ walk: null, target: null })
  },
}))

/** Resume a paused walkthrough: rebuild the list from the current deck and continue at the saved card. */
export function resumeWalk(deck: Deck) {
  const p = useWalkProgress.getState().byDeck[deck.id]
  if (!p) return false
  // keep "only unseen" off when resuming – the cards before the stop were already looked at
  const items = walkItems(deck, { ...p.opts, onlyUnseen: false })
  let idx = items.findIndex((it) => it.name === p.name && it.board === p.board)
  if (idx < 0) idx = Math.min(p.index, items.length - 1)
  if (p.opts.onlyUnseen) {
    // with "only unseen" the saved index refers to a shorter list – start at the saved card
    const rest = items.slice(Math.max(0, idx)).filter((it, i) => i === 0 || !isSeen(deck, it))
    usePrintPicker.getState().startWalk(deck.id, rest, 0, p.opts)
    return true
  }
  usePrintPicker.getState().startWalk(deck.id, items, idx, p.opts)
  return true
}

function isSeen(deck: Deck, it: WalkItem) {
  const list = it.board === 'commander' ? deck.commanders : it.board === 'tokens' ? deck.tokens ?? [] : deck.cards
  return list.some((c) => c.name === it.name && (it.board !== 'tokens' || c.oracleId === it.oracleId) && (c.chosen || c.printSeen))
}

/** Wait (up to `ms`) until the artwork counts of these cards are known, so the walkthrough can skip single-art cards. */
export function ensureArtCounts(oracleIds: (string | undefined)[], ms = 4000): Promise<void> {
  const ids = oracleIds.filter((id): id is string => !!id)
  ids.forEach((id) => requestArtCount(id))
  const known = () => ids.every((id) => id in useArtCounts.getState().counts)
  if (known()) return Promise.resolve()
  return new Promise((resolve) => {
    const stop = () => {
      unsub()
      window.clearTimeout(t)
      resolve()
    }
    const unsub = useArtCounts.subscribe(() => known() && stop())
    const t = window.setTimeout(stop, ms)
  })
}
