/**
 * Favourite printings ("Lieblingsversionen"), keyed by card name.
 * Used to sort the print picker and to pick the printing automatically when a card is added
 * or imported without an explicit print.
 */
import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { ScryfallCard } from '@/lib/scryfall'
import { isTokenLike, toDeckCard, type DeckCard } from './deckCard'
import { useSettings } from './settings'
import { accountStorage } from '@/lib/account/accountData'
import { NEEDS_ACCOUNT, requireAccount } from '@/lib/account/gate'

export interface FavPrint extends DeckCard {
  addedAt: number
}

interface PrintsState {
  /** name (lowercase) → favourite prints, first = preferred */
  favs: Record<string, FavPrint[]>
  toggle: (card: ScryfallCard | DeckCard) => boolean
  isFav: (printId: string) => boolean
  /** Make a favourite the preferred (first) one */
  makePreferred: (name: string, printId: string) => void
  remove: (name: string, printId: string) => void
  preferred: (name: string) => FavPrint | undefined
  /**
   * Like `preferred`, but safe for tokens: many different tokens share a name ("Soldier", "Spirit"),
   * so a token only takes a favourite of the very same token (oracle id).
   */
  preferredFor: (c: { name: string; oracleId?: string; typeLine?: string; layout?: string }) => FavPrint | undefined
  favoritesFor: (name: string) => FavPrint[]
}

const key = (name: string) => name.toLowerCase()

export const usePrints = create<PrintsState>()(
  persist(
    (set, get) => ({
      favs: {},
      toggle: (card) => {
        if (!requireAccount(NEEDS_ACCOUNT.prints)) return false
        const dc = (card as ScryfallCard).object === 'card' ? toDeckCard(card as ScryfallCard, 1) : { ...(card as DeckCard), qty: 1 }
        const k = key(dc.name)
        const list = get().favs[k] ?? []
        const exists = list.some((f) => f.id === dc.id)
        const next = exists ? list.filter((f) => f.id !== dc.id) : [...list, { ...dc, category: undefined, foil: undefined, addedAt: Date.now() }]
        set((s) => {
          const favs = { ...s.favs }
          if (next.length) favs[k] = next
          else delete favs[k]
          return { favs }
        })
        return !exists
      },
      isFav: (printId) => Object.values(get().favs).some((l) => l.some((f) => f.id === printId)),
      makePreferred: (name, printId) =>
        requireAccount(NEEDS_ACCOUNT.prints) &&
        set((s) => {
          const list = s.favs[key(name)] ?? []
          const f = list.find((x) => x.id === printId)
          if (!f) return s
          return { favs: { ...s.favs, [key(name)]: [f, ...list.filter((x) => x.id !== printId)] } }
        }),
      remove: (name, printId) =>
        set((s) => {
          const favs = { ...s.favs }
          const list = (favs[key(name)] ?? []).filter((x) => x.id !== printId)
          if (list.length) favs[key(name)] = list
          else delete favs[key(name)]
          return { favs }
        }),
      preferred: (name) => get().favs[key(name)]?.[0] ?? get().favs[key(name.split(' // ')[0])]?.[0],
      preferredFor: (c) => {
        if (!isTokenLike(c)) return get().preferred(c.name)
        if (!c.oracleId) return undefined
        return (get().favs[key(c.name)] ?? []).find((f) => f.oracleId === c.oracleId)
      },
      favoritesFor: (name) => get().favs[key(name)] ?? [],
    }),
    { name: 'mf-print-favs', storage: accountStorage, version: 1 },
  ),
)

/** Ids of all favourite prints (non-reactive snapshot). */
export function favPrintIds(): Set<string> {
  return new Set(Object.values(usePrints.getState().favs).flatMap((l) => l.map((f) => f.id)))
}

/**
 * Did the player pick this printing (vs. an automatic default)? True for prints marked when picked,
 * favourite prints and imported lists (Moxfield, Archidekt … keep the player's printings) – the last
 * two also cover decks saved before the "chosen" flag existed.
 */
export function isChosenPrint(c: { id: string; chosen?: boolean }, deckSource: string | undefined, favIds: Set<string>): boolean {
  return !!c.chosen || deckSource === 'import' || favIds.has(c.id)
}

const SCRYFALL_SIZE = /^(https:\/\/cards\.scryfall\.io\/)(small|normal|large|png|art_crop|border_crop)(\/(?:front|back)\/)/

/**
 * The image of the favourite print in the same size / face as `url` (a Scryfall image URL), so a
 * small thumbnail stays small and an art crop stays an art crop. Falls back to the stored normal image.
 */
export function favImageLike(fav: Pick<FavPrint, 'id' | 'image' | 'art' | 'backImage'>, url: string | undefined, back = false): string | undefined {
  const m = url ? SCRYFALL_SIZE.exec(url) : null
  const size = m?.[2] ?? 'normal'
  if (size === 'art_crop' && !back) return fav.art ?? fav.image
  const base = back ? fav.backImage : fav.image
  if (!base) return undefined
  if (size === 'normal') return base
  const ext = size === 'png' ? 'png' : 'jpg'
  return base.replace(SCRYFALL_SIZE, `$1${size}$3`).replace(/\.jpg(\?|$)/, `.${ext}$1`)
}

/**
 * The favourite print to show instead of the card's own image ("Lieblings-Artworks überall"),
 * or undefined when the setting is off, the card has no favourite or it already is that print.
 */
export function useFavArt(name: string | undefined, printId: string | undefined, enabled = true, oracleId?: string): FavPrint | undefined {
  const on = useSettings((s) => s.favArtEverywhere) && enabled && !!name
  // tokens share names ("Soldier") – a token favourite only stands in for the very same token
  const fav = usePrints((s) => (on && name ? (s.favs[key(name)] ?? s.favs[key(name.split(' // ')[0])])?.find((f) => !isTokenLike(f) || (!!oracleId && f.oracleId === oracleId)) : undefined))
  if (!fav || (printId && fav.id === printId)) return undefined
  return fav
}

/** Reactive set of favourite print ids (for highlighting). */
export function useFavPrintIds(): Set<string> {
  const favs = usePrints((s) => s.favs)
  const ids = new Set<string>()
  for (const l of Object.values(favs)) for (const f of l) ids.add(f.id)
  return ids
}
