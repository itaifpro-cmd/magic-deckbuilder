/**
 * Print sheet layout (pure maths, all values in millimetres, origin top-left).
 *
 * Bleed = the card image is extended beyond the cut line on every side. Neighbouring cards
 * must not overlap with their bleed, so the effective spacing is max(gap, 2 × bleed).
 */
import { isBasicLand, type DeckCard } from '@/store/deckCard'
import type { Deck } from '@/store/decks'
import { useCustomArts } from '@/store/customArts'

export type Paper = 'a4' | 'letter'
export type CardSize = 'standard' | 'poker'
export type Quality = 'png' | 'large'

export const PAPERS: Record<Paper, { w: number; h: number; label: string }> = {
  a4: { w: 210, h: 297, label: 'A4' },
  letter: { w: 215.9, h: 279.4, label: 'US Letter' },
}

export const CARD_SIZES: Record<CardSize, { w: number; h: number; label: string }> = {
  standard: { w: 63, h: 88, label: '63 × 88 mm (Standard)' },
  poker: { w: 63.5, h: 88.9, label: '63,5 × 88,9 mm (2,5″ × 3,5″)' },
}

export interface PrintOptions {
  paper: Paper
  cardSize: CardSize
  /** space between cut lines of neighbouring cards */
  gap: number
  /** edge extension per side: 0, 1 or 3 mm */
  bleed: number
  cropMarks: boolean
  includeBasics: boolean
  includeBacks: boolean
  includeCommanders: boolean
  includeSide: boolean
  includeMaybe: boolean
  /** tokens of the deck (automatic and own) */
  includeTokens: boolean
  quality: Quality
}

export const DEFAULT_PRINT_OPTIONS: PrintOptions = {
  paper: 'a4',
  cardSize: 'standard',
  gap: 0,
  bleed: 0,
  cropMarks: true,
  includeBasics: true,
  includeBacks: true,
  includeCommanders: true,
  includeSide: false,
  includeMaybe: false,
  includeTokens: true,
  quality: 'png',
}

/** page edge we keep free of content (bleed may reach into it) */
const EDGE = 1

export interface SheetLayout {
  pageW: number
  pageH: number
  cardW: number
  cardH: number
  bleed: number
  /** distance between the cut lines of neighbouring cards */
  spacing: number
  cols: number
  rows: number
  perPage: number
  /** top-left of the first card's CUT area */
  originX: number
  originY: number
}

export function computeLayout(o: Pick<PrintOptions, 'paper' | 'cardSize' | 'gap' | 'bleed'>): SheetLayout {
  const { w: pageW, h: pageH } = PAPERS[o.paper]
  const { w: cardW, h: cardH } = CARD_SIZES[o.cardSize]
  const bleed = Math.max(0, o.bleed)
  const spacing = Math.max(o.gap, 2 * bleed)
  const fit = (avail: number, card: number) => Math.max(1, Math.floor((avail - 2 * EDGE - 2 * bleed + spacing) / (card + spacing)))
  const cols = fit(pageW, cardW)
  const rows = fit(pageH, cardH)
  const gridW = cols * cardW + (cols - 1) * spacing
  const gridH = rows * cardH + (rows - 1) * spacing
  return { pageW, pageH, cardW, cardH, bleed, spacing, cols, rows, perPage: cols * rows, originX: (pageW - gridW) / 2, originY: (pageH - gridH) / 2 }
}

/** Cut-area rectangle of the n-th card on a page. */
export function slotRect(l: SheetLayout, i: number) {
  const col = i % l.cols
  const row = Math.floor(i / l.cols)
  return { x: l.originX + col * (l.cardW + l.spacing), y: l.originY + row * (l.cardH + l.spacing), w: l.cardW, h: l.cardH }
}

export interface CropMark {
  x1: number
  y1: number
  x2: number
  y2: number
}

/** Short marks in the page margins on every cut line (outside the printed area). */
export function cropMarks(l: SheetLayout, cardsOnPage: number): CropMark[] {
  if (!cardsOnPage) return []
  const usedRows = Math.ceil(cardsOnPage / l.cols)
  const usedCols = usedRows > 1 ? l.cols : cardsOnPage
  const xs = new Set<number>()
  const ys = new Set<number>()
  for (let c = 0; c < usedCols; c++) {
    const x = l.originX + c * (l.cardW + l.spacing)
    xs.add(x)
    xs.add(x + l.cardW)
  }
  for (let r = 0; r < usedRows; r++) {
    const y = l.originY + r * (l.cardH + l.spacing)
    ys.add(y)
    ys.add(y + l.cardH)
  }
  const top = l.originY - l.bleed
  const bottom = l.originY + usedRows * l.cardH + (usedRows - 1) * l.spacing + l.bleed
  const left = l.originX - l.bleed
  const right = l.originX + usedCols * l.cardW + (usedCols - 1) * l.spacing + l.bleed
  const len = (space: number) => Math.min(6, Math.max(0, space - 0.8))
  const out: CropMark[] = []
  const lenTop = len(top)
  const lenBottom = len(l.pageH - bottom)
  const lenLeft = len(left)
  const lenRight = len(l.pageW - right)
  for (const x of xs) {
    if (lenTop > 0.5) out.push({ x1: x, y1: top - 0.5, x2: x, y2: top - 0.5 - lenTop })
    if (lenBottom > 0.5) out.push({ x1: x, y1: bottom + 0.5, x2: x, y2: bottom + 0.5 + lenBottom })
  }
  for (const y of ys) {
    if (lenLeft > 0.5) out.push({ x1: left - 0.5, y1: y, x2: left - 0.5 - lenLeft, y2: y })
    if (lenRight > 0.5) out.push({ x1: right + 0.5, y1: y, x2: right + 0.5 + lenRight, y2: y })
  }
  return out
}

// ------------------------------------------------------------------ what gets printed

export interface PrintEntry {
  /** stable key: board + print id */
  key: string
  card: DeckCard
  board: 'commander' | 'main' | 'side' | 'maybe' | 'tokens'
  /** copies from the deck */
  deckQty: number
}

export interface PrintItem {
  key: string
  id: string
  name: string
  back: boolean
  /** preview image (normal size) */
  preview?: string
  set: string
  collector?: string
}

export function printEntries(deck: Deck, o: Pick<PrintOptions, 'includeCommanders' | 'includeSide' | 'includeMaybe' | 'includeBasics'> & Partial<Pick<PrintOptions, 'includeTokens'>>): PrintEntry[] {
  const out: PrintEntry[] = []
  const add = (list: DeckCard[] | undefined, board: PrintEntry['board']) => {
    for (const card of list ?? []) {
      if (!o.includeBasics && isBasicLand(card.name)) continue
      out.push({ key: `${board}:${card.id}`, card, board, deckQty: card.qty })
    }
  }
  if (o.includeCommanders) add(deck.commanders, 'commander')
  const main = [...deck.cards].sort((a, b) => Number(isBasicLand(a.name)) - Number(isBasicLand(b.name)) || a.name.localeCompare(b.name))
  add(main, 'main')
  if (o.includeSide) add(deck.side, 'side')
  if (o.includeMaybe) add(deck.maybe, 'maybe')
  if (o.includeTokens) add([...(deck.tokens ?? [])].sort((a, b) => a.name.localeCompare(b.name)), 'tokens')
  return out
}

/** Expand entries by quantity (overrides by key) – DFC backs follow their front. */
export function printItems(entries: PrintEntry[], qty: Record<string, number>, includeBacks: boolean): PrintItem[] {
  const out: PrintItem[] = []
  for (const e of entries) {
    const n = qty[e.key] ?? e.deckQty
    for (let k = 0; k < n; k++) {
      const own = customFace(e.card)
      const front = own?.face === 0 ? own.id : e.card.id
      const back = own?.face === 1 ? own.id : e.card.id
      out.push({ key: `${e.key}#${k}`, id: front, name: e.card.name, back: false, preview: own?.face === 0 ? undefined : e.card.image, set: e.card.set, collector: e.card.collector })
      if (includeBacks && e.card.backImage)
        out.push({ key: `${e.key}#${k}b`, id: back, name: `${e.card.name} (Rückseite)`, back: true, preview: own?.face === 1 ? undefined : e.card.backImage, set: e.card.set, collector: e.card.collector })
    }
  }
  return out
}

/** Own artwork of an entry as pseudo print id "custom:<artId>:<version>" (resolved by printImage). */
function customFace(card: DeckCard): { id: string; face: number } | undefined {
  if (!card.custom) return undefined
  const art = useCustomArts.getState().byId(card.custom)
  if (!art) return undefined
  return { id: `${CUSTOM_PREFIX}${art.id}:${art.updatedAt}`, face: art.face }
}

export const CUSTOM_PREFIX = 'custom:'
export const customArtIdOf = (printId: string) => (printId.startsWith(CUSTOM_PREFIX) ? printId.slice(CUSTOM_PREFIX.length).split(':')[0] : undefined)

export function paginate<T>(items: T[], perPage: number): T[][] {
  const pages: T[][] = []
  for (let i = 0; i < items.length; i += perPage) pages.push(items.slice(i, i + perPage))
  return pages
}
