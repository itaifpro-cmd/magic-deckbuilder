import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { uid } from '@/lib/id'
import { cardImage, priceEur, type Color, type ScryfallCard, COLORS } from '@/lib/scryfall'

/** Snapshot of a card inside a deck (enough to render without network). */
export interface DeckCard {
  id: string
  name: string
  qty: number
  image?: string
  art?: string
  typeLine: string
  cmc: number
  manaCost?: string
  colors?: Color[]
  colorIdentity: Color[]
  set: string
  rarity: string
  priceEur?: number | null
  gameChanger?: boolean
  /** user defined group (overrides type grouping) */
  category?: string
}

export type DeckSource = 'manual' | 'edhrec' | 'import' | 'random'

export interface Deck {
  id: string
  name: string
  description?: string
  commanders: DeckCard[]
  cards: DeckCard[]
  maybe: DeckCard[]
  createdAt: number
  updatedAt: number
  source: DeckSource
  sourceUrl?: string
  tags: string[]
  favorite?: boolean
  /** art_crop url for tiles */
  coverArt?: string
}

export function toDeckCard(c: ScryfallCard, qty = 1): DeckCard {
  return {
    id: c.id,
    name: c.name,
    qty,
    image: cardImage(c, 'normal'),
    art: cardImage(c, 'art_crop'),
    typeLine: c.type_line ?? c.card_faces?.[0]?.type_line ?? '',
    cmc: c.cmc ?? 0,
    manaCost: c.mana_cost ?? c.card_faces?.[0]?.mana_cost,
    colors: c.colors ?? c.card_faces?.[0]?.colors,
    colorIdentity: c.color_identity ?? [],
    set: c.set,
    rarity: c.rarity,
    priceEur: priceEur(c),
    gameChanger: c.game_changer,
  }
}

export function deckColorIdentity(d: Pick<Deck, 'commanders'>): Color[] {
  const s = new Set<Color>()
  d.commanders.forEach((c) => c.colorIdentity.forEach((x) => s.add(x)))
  return COLORS.filter((c) => s.has(c))
}

export function deckCount(d: Pick<Deck, 'commanders' | 'cards'>): number {
  return d.commanders.length + d.cards.reduce((s, c) => s + c.qty, 0)
}

export function deckPrice(d: Pick<Deck, 'commanders' | 'cards'>): number {
  return [...d.commanders, ...d.cards].reduce((s, c) => s + (c.priceEur ?? 0) * c.qty, 0)
}

const BASICS = /^(Plains|Island|Swamp|Mountain|Forest|Wastes|Snow-Covered (Plains|Island|Swamp|Mountain|Forest))$/
export const isBasicLand = (name: string) => BASICS.test(name)
const ANY_NUMBER = /^(Relentless Rats|Rat Colony|Shadowborn Apostle|Persistent Petitioners|Dragon's Approach|Slime Against Humanity|Hare Apparent|Templar Knight|Seven Dwarves|Nazgûl|Tempest Hawk|Cid, Timeless Artificer)$/
export const allowsMultiple = (name: string) => isBasicLand(name) || ANY_NUMBER.test(name)

interface DecksState {
  decks: Deck[]
  createDeck: (partial?: Partial<Deck>) => Deck
  updateDeck: (id: string, patch: Partial<Deck>) => void
  deleteDeck: (id: string) => void
  duplicateDeck: (id: string) => Deck | undefined
  addCard: (deckId: string, card: ScryfallCard | DeckCard, opts?: { qty?: number; board?: 'main' | 'maybe' }) => { ok: boolean; reason?: string }
  removeCard: (deckId: string, cardId: string, board?: 'main' | 'maybe' | 'commander') => void
  setQty: (deckId: string, cardId: string, qty: number) => void
  setCommander: (deckId: string, card: ScryfallCard | DeckCard, slot?: 0 | 1) => void
  moveCard: (deckId: string, cardId: string, from: 'main' | 'maybe', to: 'main' | 'maybe') => void
  swapPrint: (deckId: string, oldId: string, card: ScryfallCard) => void
}

function isDeckCard(c: ScryfallCard | DeckCard): c is DeckCard {
  return (c as DeckCard).qty !== undefined && (c as ScryfallCard).object === undefined
}

export const useDecks = create<DecksState>()(
  persist(
    (set, get) => ({
      decks: [],
      createDeck: (partial = {}) => {
        const now = Date.now()
        const deck: Deck = {
          id: uid('d'),
          name: 'Neues Deck',
          commanders: [],
          cards: [],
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
      updateDeck: (id, patch) =>
        set((s) => ({ decks: s.decks.map((d) => (d.id === id ? { ...d, ...patch, updatedAt: Date.now() } : d)) })),
      deleteDeck: (id) => set((s) => ({ decks: s.decks.filter((d) => d.id !== id) })),
      duplicateDeck: (id) => {
        const d = get().decks.find((x) => x.id === id)
        if (!d) return undefined
        const copy = { ...structuredClone(d), id: uid('d'), name: `${d.name} (Kopie)`, createdAt: Date.now(), updatedAt: Date.now() }
        set((s) => ({ decks: [copy, ...s.decks] }))
        return copy
      },
      addCard: (deckId, card, opts = {}) => {
        const dc = isDeckCard(card) ? { ...card, qty: opts.qty ?? card.qty ?? 1 } : toDeckCard(card, opts.qty ?? 1)
        const deck = get().decks.find((d) => d.id === deckId)
        if (!deck) return { ok: false, reason: 'Deck nicht gefunden' }
        const board = opts.board ?? 'main'
        const list = board === 'main' ? deck.cards : deck.maybe
        const existing = list.find((c) => c.name === dc.name)
        if (board === 'main') {
          if (deck.commanders.some((c) => c.name === dc.name)) return { ok: false, reason: `${dc.name} ist schon dein Commander` }
          if (existing && !allowsMultiple(dc.name)) return { ok: false, reason: `${dc.name} ist schon im Deck (Singleton)` }
        }
        const next = existing
          ? list.map((c) => (c.name === dc.name ? { ...c, qty: c.qty + dc.qty } : c))
          : [...list, dc]
        get().updateDeck(deckId, board === 'main' ? { cards: next } : { maybe: next })
        return { ok: true }
      },
      removeCard: (deckId, cardId, board = 'main') => {
        const deck = get().decks.find((d) => d.id === deckId)
        if (!deck) return
        if (board === 'commander') get().updateDeck(deckId, { commanders: deck.commanders.filter((c) => c.id !== cardId) })
        else if (board === 'maybe') get().updateDeck(deckId, { maybe: deck.maybe.filter((c) => c.id !== cardId) })
        else get().updateDeck(deckId, { cards: deck.cards.filter((c) => c.id !== cardId) })
      },
      setQty: (deckId, cardId, qty) => {
        const deck = get().decks.find((d) => d.id === deckId)
        if (!deck) return
        if (qty <= 0) return get().removeCard(deckId, cardId)
        get().updateDeck(deckId, { cards: deck.cards.map((c) => (c.id === cardId ? { ...c, qty } : c)) })
      },
      setCommander: (deckId, card, slot = 0) => {
        const deck = get().decks.find((d) => d.id === deckId)
        if (!deck) return
        const dc = isDeckCard(card) ? { ...card, qty: 1 } : toDeckCard(card, 1)
        const commanders = [...deck.commanders]
        commanders[slot] = dc
        const clean = commanders.filter(Boolean)
        get().updateDeck(deckId, {
          commanders: clean,
          cards: deck.cards.filter((c) => c.name !== dc.name),
          coverArt: deck.coverArt && slot !== 0 ? deck.coverArt : clean[0]?.art,
        })
      },
      moveCard: (deckId, cardId, from, to) => {
        const deck = get().decks.find((d) => d.id === deckId)
        if (!deck || from === to) return
        const src = from === 'main' ? deck.cards : deck.maybe
        const card = src.find((c) => c.id === cardId)
        if (!card) return
        const rest = src.filter((c) => c.id !== cardId)
        const dst = to === 'main' ? deck.cards : deck.maybe
        const merged = dst.some((c) => c.name === card.name) ? dst : [...dst, { ...card, qty: to === 'main' && !allowsMultiple(card.name) ? 1 : card.qty }]
        get().updateDeck(deckId, from === 'main' ? { cards: rest, maybe: merged } : { maybe: rest, cards: merged })
      },
      swapPrint: (deckId, oldId, card) => {
        const deck = get().decks.find((d) => d.id === deckId)
        if (!deck) return
        const swap = (list: DeckCard[]) => list.map((c) => (c.id === oldId ? { ...toDeckCard(card, c.qty), category: c.category } : c))
        const commanders = swap(deck.commanders)
        get().updateDeck(deckId, { cards: swap(deck.cards), maybe: swap(deck.maybe), commanders, coverArt: commanders[0]?.art ?? deck.coverArt })
      },
    }),
    { name: 'mf-decks', version: 1 },
  ),
)
