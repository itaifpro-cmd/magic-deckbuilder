import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { uid } from '@/lib/id'
import { COLORS, type Color, type ScryfallCard } from '@/lib/scryfall'
import { toDeckCard, type Board, type DeckCard } from './deckCard'
import { usePrints } from './prints'
import { accountStorage } from '@/lib/account/accountData'

export { toDeckCard, isBasicLand, allowsMultiple, isTokenLike } from './deckCard'
export type { DeckCard, Board } from './deckCard'

export type DeckSource = 'manual' | 'edhrec' | 'import' | 'random'

export interface Deck {
  id: string
  name: string
  description?: string
  commanders: DeckCard[]
  cards: DeckCard[]
  /** Sideboard (kept from imports; not counted) */
  side?: DeckCard[]
  maybe: DeckCard[]
  /** Tokens (not counted): the ones the cards make are kept in sync automatically (`auto`), own ones stay */
  tokens?: DeckCard[]
  /** oracle ids of automatic tokens the player removed – not added again */
  hiddenTokens?: string[]
  createdAt: number
  updatedAt: number
  source: DeckSource
  sourceUrl?: string
  tags: string[]
  favorite?: boolean
  /** art_crop url for tiles */
  coverArt?: string
  notes?: string
  /** id of the public snapshot in Firestore (shared/{shareId}) when the deck is shared */
  shareId?: string
  /** public: the shared deck is also listed for everyone (Entdecken → Community); without it only the link works */
  listed?: boolean
  /** Commander bracket the owner aims for (1–5); unset = use the estimate from the cards */
  bracket?: BracketLevel
  /** Franchise-only deck (franchise id): search and suggestions stick to this franchise */
  franchise?: string
}

export type BracketLevel = 1 | 2 | 3 | 4 | 5

/** Who can see a deck: only the owner, everyone with the link, or everyone (listed). */
export type DeckVisibility = 'private' | 'link' | 'public'
export function deckVisibility(d: Pick<Deck, 'shareId' | 'listed'>): DeckVisibility {
  return !d.shareId ? 'private' : d.listed ? 'public' : 'link'
}

export function boardList(d: Deck, board: Board): DeckCard[] {
  if (board === 'commander') return d.commanders
  if (board === 'main') return d.cards
  if (board === 'side') return d.side ?? []
  if (board === 'tokens') return d.tokens ?? []
  return d.maybe
}

const BOARDS: Board[] = ['commander', 'main', 'side', 'maybe', 'tokens']

function boardPatch(board: Board, list: DeckCard[]): Partial<Deck> {
  if (board === 'commander') return { commanders: list }
  if (board === 'main') return { cards: list }
  if (board === 'side') return { side: list }
  if (board === 'tokens') return { tokens: list }
  return { maybe: list }
}

export function deckColorIdentity(d: Pick<Deck, 'commanders'>): Color[] {
  const s = new Set<Color>()
  d.commanders.forEach((c) => c.colorIdentity.forEach((x) => s.add(x)))
  return COLORS.filter((c) => s.has(c))
}

/** Commander + main deck card count (what has to be 100). */
export function deckCount(d: Pick<Deck, 'commanders' | 'cards'>): number {
  return d.commanders.reduce((s, c) => s + c.qty, 0) + d.cards.reduce((s, c) => s + c.qty, 0)
}

export function deckPrice(d: Pick<Deck, 'commanders' | 'cards'>, currency: 'eur' | 'usd' = 'eur'): number {
  return [...d.commanders, ...d.cards].reduce((s, c) => s + ((currency === 'usd' ? c.priceUsd ?? c.priceEur : c.priceEur ?? c.priceUsd) ?? 0) * c.qty, 0)
}

/** All entries (variants) of a card name on a board. */
export function variantsOf(d: Deck, name: string, board: Board = 'main'): DeckCard[] {
  return boardList(d, board).filter((c) => c.name === name)
}

/** Which board holds this print id (first match). */
export function findEntry(d: Deck, printId: string): { board: Board; card: DeckCard } | undefined {
  for (const b of BOARDS) {
    const card = boardList(d, b).find((c) => c.id === printId)
    if (card) return { board: b, card }
  }
  return undefined
}

function isDeckCard(c: ScryfallCard | DeckCard): c is DeckCard {
  return (c as ScryfallCard).object === undefined && (c as DeckCard).typeLine !== undefined
}

/** Merge an entry into a list: same print → add quantity, else append. */
function mergeInto(list: DeckCard[], dc: DeckCard): DeckCard[] {
  const i = list.findIndex((c) => c.id === dc.id)
  if (i < 0) return [...list, dc]
  const next = [...list]
  next[i] = { ...next[i], qty: next[i].qty + dc.qty }
  return next
}

export interface AddOptions {
  qty?: number
  board?: Board
  /** true = keep exactly this printing; false (default) = prefer the user's favourite print */
  explicitPrint?: boolean
}

/** a deleted deck in the Papierkorb (the cloud keeps it in the deleted document) */
export interface TrashedDeck {
  deck: Deck
  deletedAt: number
}

interface DecksState {
  decks: Deck[]
  /** ids deleted here whose deletion still has to reach the cloud (sync writes it) */
  deleted: string[]
  /** Papierkorb (Meine Decks), filled from the cloud */
  trash: TrashedDeck[]
  /** sync: these deletions reached the cloud */
  settleDeleted: (ids: string[]) => void
  createDeck: (partial?: Partial<Deck>) => Deck
  updateDeck: (id: string, patch: Partial<Deck>) => void
  deleteDeck: (id: string) => void
  /** Re-insert a deleted deck (undo) */
  restoreDeck: (deck: Deck) => void
  duplicateDeck: (id: string) => Deck | undefined
  /** Never blocks: duplicates are allowed, warnings are computed separately. */
  addCard: (deckId: string, card: ScryfallCard | DeckCard, opts?: AddOptions) => { ok: boolean; reason?: string; entryId?: string }
  removeCard: (deckId: string, printId: string, board?: Board) => void
  setQty: (deckId: string, printId: string, qty: number, board?: Board) => void
  setCommander: (deckId: string, card: ScryfallCard | DeckCard, slot?: 0 | 1) => void
  moveCard: (deckId: string, printId: string, from: Board, to: Board) => void
  /** Replace the printing of one entry (merges if the new print already exists on that board). */
  swapPrint: (deckId: string, oldId: string, card: ScryfallCard | DeckCard, board?: Board) => void
  /** Many print swaps at once (franchise conversion). */
  applyPrintSwaps: (deckId: string, swaps: { fromId: string; board: Board; card: ScryfallCard | DeckCard }[]) => void
  /** Show an own artwork for this entry (undefined = official image again). */
  setCustomArt: (deckId: string, board: Board, printId: string, artId: string | undefined) => void
  /** Remember that the versions of these cards were looked at (all boards, matched by name). */
  markPrintSeen: (deckId: string, names: string[]) => void
  /** Use an artwork for every entry of a card in all decks; returns the number of entries changed. */
  setCustomArtEverywhere: (match: { oracleId?: string; name: string }, artId: string) => number
  /** Forget an artwork everywhere (after deleting it). */
  clearCustomArt: (artId: string) => void
  /**
   * Bring the automatic tokens in line with the cards: `needed` = one entry per token the cards make
   * (oracle id set). Keeps the printing / artwork of tokens already there, adds missing ones, removes
   * automatic ones no card makes any more. Own tokens (not `auto`) are never touched.
   */
  syncTokens: (deckId: string, needed: DeckCard[]) => void
  /** Show automatic tokens again that the player removed. */
  unhideTokens: (deckId: string) => void
}

/** An automatic token: the favourite print of exactly this token if there is one, else the given print. */
function snapshotToken(t: DeckCard): DeckCard {
  const fav = usePrints.getState().preferredFor(t)
  return fav ? { ...fav, qty: 1, auto: true, chosen: true, category: undefined, foil: undefined } : { ...t, qty: 1, auto: true }
}

/** Removing an automatic token by hand: remember it, so the sync doesn't bring it back. */
function hideRemovedToken(d: Deck, board: Board, printId: string): Partial<Deck> {
  if (board !== 'tokens') return {}
  const t = d.tokens?.find((c) => c.id === printId)
  if (!t?.auto || !t.oracleId) return {}
  // another entry of the same token still there → nothing to hide
  if (d.tokens!.some((c) => c.id !== printId && c.oracleId === t.oracleId)) return {}
  return { hiddenTokens: [...new Set([...(d.hiddenTokens ?? []), t.oracleId])] }
}

export const useDecks = create<DecksState>()(
  persist(
    (set, get) => {
      const withDeck = (id: string, fn: (d: Deck) => Partial<Deck> | null) => {
        const d = get().decks.find((x) => x.id === id)
        if (!d) return
        const patch = fn(d)
        if (patch) get().updateDeck(id, patch)
      }
      const snapshot = (card: ScryfallCard | DeckCard, qty: number, explicit: boolean): DeckCard => {
        const base = isDeckCard(card) ? { ...card, qty } : toDeckCard(card, qty)
        if (explicit) return isDeckCard(card) ? base : { ...base, chosen: true }
        const fav = usePrints.getState().preferredFor(base)
        return fav ? { ...fav, qty, category: base.category, foil: base.foil, chosen: true } : base
      }
      return {
        decks: [],
        deleted: [],
        trash: [],
        settleDeleted: (ids) => {
          if (!ids.some((id) => get().deleted.includes(id))) return
          set((s) => ({ deleted: s.deleted.filter((id) => !ids.includes(id)) }))
        },
        createDeck: (partial = {}) => {
          const now = Date.now()
          const deck: Deck = {
            id: uid('d'),
            name: 'Neues Deck',
            commanders: [],
            cards: [],
            side: [],
            maybe: [],
            createdAt: now,
            updatedAt: now,
            source: 'manual',
            tags: [],
            ...partial,
          }
          if (!deck.coverArt && deck.commanders[0]) deck.coverArt = deck.commanders[0].art
          set((s) => ({ decks: [deck, ...s.decks] }))
          return deck
        },
        updateDeck: (id, patch) => set((s) => ({ decks: s.decks.map((d) => (d.id === id ? { ...d, ...patch, updatedAt: Date.now() } : d)) })),
        deleteDeck: (id) =>
          set((s) => {
            const d = s.decks.find((x) => x.id === id)
            if (!d) return {}
            return {
              decks: s.decks.filter((x) => x.id !== id),
              deleted: s.deleted.includes(id) ? s.deleted : [...s.deleted, id],
              trash: [{ deck: d, deletedAt: Date.now() }, ...s.trash.filter((t) => t.deck.id !== id)],
            }
          }),
        // newer than any tombstone already written, so the deck wins over its deletion everywhere
        restoreDeck: (deck) =>
          set((s) => ({
            decks: [{ ...deck, updatedAt: Math.max(Date.now(), deck.updatedAt + 1) }, ...s.decks.filter((d) => d.id !== deck.id)],
            deleted: s.deleted.filter((id) => id !== deck.id),
            trash: s.trash.filter((t) => t.deck.id !== deck.id),
          })),
        duplicateDeck: (id) => {
          const d = get().decks.find((x) => x.id === id)
          if (!d) return undefined
          const copy = { ...structuredClone(d), id: uid('d'), name: `${d.name} (Kopie)`, createdAt: Date.now(), updatedAt: Date.now() }
          set((s) => ({ decks: [copy, ...s.decks] }))
          return copy
        },
        addCard: (deckId, card, opts = {}) => {
          const board = opts.board ?? 'main'
          const dc = snapshot(card, opts.qty ?? (isDeckCard(card) ? card.qty : 1) ?? 1, !!opts.explicitPrint)
          let ok = false
          withDeck(deckId, (d) => {
            ok = true
            return boardPatch(board, mergeInto(boardList(d, board), dc))
          })
          return ok ? { ok: true, entryId: dc.id } : { ok: false, reason: 'Deck nicht gefunden' }
        },
        removeCard: (deckId, printId, board) =>
          withDeck(deckId, (d) => {
            const b = board ?? findEntry(d, printId)?.board ?? 'main'
            return { ...boardPatch(b, boardList(d, b).filter((c) => c.id !== printId)), ...hideRemovedToken(d, b, printId) }
          }),
        setQty: (deckId, printId, qty, board) =>
          withDeck(deckId, (d) => {
            const b = board ?? findEntry(d, printId)?.board ?? 'main'
            const list = boardList(d, b)
            if (qty <= 0) return { ...boardPatch(b, list.filter((c) => c.id !== printId)), ...hideRemovedToken(d, b, printId) }
            return boardPatch(b, list.map((c) => (c.id === printId ? { ...c, qty } : c)))
          }),
        setCommander: (deckId, card, slot = 0) =>
          withDeck(deckId, (d) => {
            const dc = isDeckCard(card) ? { ...card, qty: 1 } : toDeckCard(card, 1)
            const commanders = [...d.commanders]
            commanders[slot] = dc
            const clean = commanders.filter(Boolean)
            // move one copy out of the main deck if it was there
            const cards = d.cards.flatMap((c) => (c.name === dc.name ? (c.qty > 1 ? [{ ...c, qty: c.qty - 1 }] : []) : [c]))
            return { commanders: clean, cards, coverArt: slot === 0 || !d.coverArt ? clean[0]?.art : d.coverArt }
          }),
        moveCard: (deckId, printId, from, to) =>
          withDeck(deckId, (d) => {
            if (from === to) return null
            const card = boardList(d, from).find((c) => c.id === printId)
            if (!card) return null
            const patch: Partial<Deck> = { ...boardPatch(from, boardList(d, from).filter((c) => c.id !== printId)) }
            const target = to === from ? [] : boardList({ ...d, ...patch } as Deck, to)
            Object.assign(patch, boardPatch(to, mergeInto(target, card)))
            if (to === 'commander' || from === 'commander') {
              const cmds = (patch.commanders ?? d.commanders)
              patch.coverArt = cmds[0]?.art ?? d.coverArt
            }
            return patch
          }),
        swapPrint: (deckId, oldId, card, board) =>
          withDeck(deckId, (d) => {
            const b = board ?? findEntry(d, oldId)?.board
            if (!b) return null
            const list = boardList(d, b)
            const old = list.find((c) => c.id === oldId)
            if (!old) return null
            const keep = { category: old.category, foil: old.foil, chosen: true, ...(old.auto ? { auto: true } : {}) }
            const next = isDeckCard(card) ? { ...card, qty: old.qty, ...keep } : toDeckCard(card, old.qty, keep)
            if (next.id === oldId) return null
            const without = list.filter((c) => c.id !== oldId)
            const idx = list.findIndex((c) => c.id === oldId)
            const existing = without.findIndex((c) => c.id === next.id)
            let out: DeckCard[]
            if (existing >= 0) out = without.map((c, i) => (i === existing ? { ...c, qty: c.qty + old.qty } : c))
            else {
              out = [...without]
              out.splice(idx, 0, next)
            }
            const patch = boardPatch(b, out)
            if (b === 'commander' && idx === 0) patch.coverArt = next.art
            return patch
          }),
        applyPrintSwaps: (deckId, swaps) => {
          for (const s of swaps) get().swapPrint(deckId, s.fromId, s.card, s.board)
        },
        markPrintSeen: (deckId, names) =>
          withDeck(deckId, (d) => {
            const want = new Set(names.map((n) => n.toLowerCase()))
            const hit = (c: DeckCard) => !c.printSeen && want.has(c.name.toLowerCase())
            const patch: Partial<Deck> = {}
            for (const b of BOARDS) {
              const list = boardList(d, b)
              if (list.some(hit)) Object.assign(patch, boardPatch(b, list.map((c) => (hit(c) ? { ...c, printSeen: true } : c))))
            }
            return Object.keys(patch).length ? patch : null
          }),
        setCustomArt: (deckId, board, printId, artId) =>
          withDeck(deckId, (d) => {
            const list = boardList(d, board)
            if (!list.some((c) => c.id === printId && c.custom !== artId)) return null
            return boardPatch(
              board,
              list.map((c) => (c.id === printId ? { ...c, custom: artId } : c)),
            )
          }),
        setCustomArtEverywhere: (match, artId) => {
          let n = 0
          const hit = (c: DeckCard) => (match.oracleId && c.oracleId ? c.oracleId === match.oracleId : c.name === match.name) && c.custom !== artId
          set((s) => ({
            decks: s.decks.map((d) => {
              const patch: Partial<Deck> = {}
              for (const b of BOARDS) {
                const list = boardList(d, b)
                if (!list.some(hit)) continue
                Object.assign(
                  patch,
                  boardPatch(
                    b,
                    list.map((c) => (hit(c) ? (n++, { ...c, custom: artId }) : c)),
                  ),
                )
              }
              return Object.keys(patch).length ? { ...d, ...patch, updatedAt: Date.now() } : d
            }),
          }))
          return n
        },
        syncTokens: (deckId, needed) =>
          withDeck(deckId, (d) => {
            const current = d.tokens ?? []
            const hidden = new Set(d.hiddenTokens ?? [])
            const want = new Map(needed.filter((t) => t.oracleId && !hidden.has(t.oracleId)).map((t) => [t.oracleId!, t]))
            const covered = new Set(current.map((t) => t.oracleId).filter(Boolean))
            // automatic ones no card makes any more go; own tokens and everything still needed stay as they are
            const kept = current.filter((t) => !t.auto || (t.oracleId && want.has(t.oracleId)))
            const added = [...want.values()].filter((t) => !covered.has(t.oracleId)).map((t) => snapshotToken(t))
            if (!added.length && kept.length === current.length) return null
            // hidden ids of tokens no card makes any more are forgotten (adding such a card later brings the token back)
            const hiddenTokens = (d.hiddenTokens ?? []).filter((id) => needed.some((t) => t.oracleId === id))
            return { tokens: [...kept, ...added], ...(hiddenTokens.length !== (d.hiddenTokens ?? []).length ? { hiddenTokens } : {}) }
          }),
        unhideTokens: (deckId) => withDeck(deckId, (d) => (d.hiddenTokens?.length ? { hiddenTokens: [] } : null)),
        clearCustomArt: (artId) =>
          set((s) => ({
            decks: s.decks.map((d) => {
              const patch: Partial<Deck> = {}
              for (const b of BOARDS) {
                const list = boardList(d, b)
                if (!list.some((c) => c.custom === artId)) continue
                Object.assign(patch, boardPatch(b, list.map((c) => (c.custom === artId ? { ...c, custom: undefined } : c))))
              }
              return Object.keys(patch).length ? { ...d, ...patch, updatedAt: Date.now() } : d
            }),
          })),
      }
    },
    {
      // only in memory – the decks live in the account (see lib/account/accountData.ts)
      name: 'mf-decks', storage: accountStorage,
      version: 2,
      migrate: (state, version) => {
        const s = state as { decks?: Deck[] }
        if (version < 2 && s?.decks) s.decks = s.decks.map((d) => ({ ...d, side: d.side ?? [] }))
        return s as unknown as DecksState
      },
    },
  ),
)
