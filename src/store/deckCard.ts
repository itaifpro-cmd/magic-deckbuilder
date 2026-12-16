/**
 * Deck entries are PRINT-LEVEL: one entry = one Scryfall printing with a quantity.
 * The same card name may appear several times with different printings
 * (e.g. 2× Forest from set A + 2× Forest from set B).
 */
import { cardImage, priceEur, priceUsd, type Color, type ScryfallCard } from '@/lib/scryfall'

export interface DeckCard {
  /** Scryfall print id */
  id: string
  oracleId?: string
  name: string
  qty: number
  /** normal-size front image */
  image?: string
  /** art crop (tiles, avatars) */
  art?: string
  /** back face image for double-faced cards */
  backImage?: string
  typeLine: string
  cmc: number
  manaCost?: string
  colors?: Color[]
  colorIdentity: Color[]
  set: string
  setName?: string
  collector?: string
  releasedAt?: string
  rarity: string
  priceEur?: number | null
  priceUsd?: number | null
  gameChanger?: boolean
  /** Commander legality snapshot */
  legal?: 'legal' | 'not_legal' | 'banned' | 'restricted'
  layout?: string
  foil?: boolean
  /** user defined group (overrides type grouping) */
  category?: string
  /** own artwork ("Eigene Artworks", id) shown and printed instead of the official image – stays on this device */
  custom?: string
  /** the user picked this printing (print picker, favourite print, franchise conversion) – not an automatic default */
  chosen?: boolean
  /** the user looked at the versions of this card (opened the picker, a bulk print tool checked it) */
  printSeen?: boolean
  /** tokens only: power / toughness (tells apart same-named tokens in a game) */
  power?: string
  toughness?: string
  /** tokens board: added automatically because a card in the deck makes this token (removed again when no card needs it) */
  auto?: boolean
}

export type Board = 'commander' | 'main' | 'side' | 'maybe' | 'tokens'

/** Tokens, emblems and helper cards (Monarch, Initiative, dungeons …) – not part of the 100 cards. */
export function isTokenLike(c: { typeLine?: string; layout?: string }): boolean {
  return /^(token|double_faced_token|emblem)$/.test(c.layout ?? '') || /^(Token\b|Emblem\b|Dungeon\b)/.test(c.typeLine ?? '')
}

export function toDeckCard(c: ScryfallCard, qty = 1, extra: Partial<DeckCard> = {}): DeckCard {
  const back = c.card_faces?.[1]?.image_uris ? cardImage(c, 'normal', 1) : undefined
  return {
    id: c.id,
    oracleId: c.oracle_id,
    name: c.name,
    qty,
    image: cardImage(c, 'normal'),
    art: cardImage(c, 'art_crop'),
    backImage: back,
    typeLine: c.type_line ?? c.card_faces?.[0]?.type_line ?? '',
    cmc: c.cmc ?? 0,
    manaCost: c.mana_cost ?? c.card_faces?.map((f) => f.mana_cost).filter(Boolean).join(' // '),
    colors: c.colors ?? c.card_faces?.[0]?.colors,
    colorIdentity: c.color_identity ?? [],
    set: c.set,
    setName: c.set_name,
    collector: c.collector_number,
    releasedAt: c.released_at,
    rarity: c.rarity,
    priceEur: priceEur(c),
    priceUsd: priceUsd(c),
    gameChanger: c.game_changer,
    legal: c.legalities?.commander,
    layout: c.layout,
    ...(isTokenLike({ typeLine: c.type_line, layout: c.layout }) && c.power !== undefined ? { power: c.power, toughness: c.toughness } : {}),
    ...extra,
  }
}

const BASICS = /^(Plains|Island|Swamp|Mountain|Forest|Wastes|Snow-Covered (Plains|Island|Swamp|Mountain|Forest|Wastes))$/
export const isBasicLand = (name: string) => BASICS.test(name)
const ANY_NUMBER =
  /^(Relentless Rats|Rat Colony|Shadowborn Apostle|Persistent Petitioners|Dragon's Approach|Slime Against Humanity|Hare Apparent|Templar Knight|Seven Dwarves|Nazgûl|Tempest Hawk|Cid, Timeless Artificer)$/
export const allowsMultiple = (name: string) => isBasicLand(name) || ANY_NUMBER.test(name)
