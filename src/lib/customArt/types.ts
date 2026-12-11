/** Custom artworks ("Eigene Artworks"): an existing card with your own picture, name and artist. */

/**
 * Frame designs – only official Magic frames:
 *  - original:   2015 frame, built from a real scan (the card's own print or one in the chosen colour)
 *  - extended:   Extended Art frame, built from a real scan
 *  - fullart:    full-art look (Final Fantasy / Secret Lair): lettering directly on the picture
 *  - textless:   full art without rules text
 *  - standard / borderless: older saved designs, shown as original / fullart
 */
export type FrameStyle = 'original' | 'standard' | 'extended' | 'fullart' | 'borderless' | 'textless'

/** Frame colour: auto = derived from the card (colours, artifact, land). */
export type FrameColor = 'auto' | 'W' | 'U' | 'B' | 'R' | 'G' | 'M' | 'A' | 'L'

export interface ArtTransform {
  /** offset of the picture centre, as a fraction of the art window size */
  x: number
  y: number
  /** 1 = cover the art window */
  scale: number
  /** degrees */
  rotate: number
  flipX: boolean
}

export const DEFAULT_TRANSFORM: ArtTransform = { x: 0, y: 0, scale: 1, rotate: 0, flipX: false }

export interface CustomArt {
  id: string
  /** Scryfall print the card data (text, cost, set) comes from */
  cardId: string
  oracleId?: string
  /** official card name */
  oracleName: string
  /** shown name – e.g. a flavor name like on Universes-Beyond / Godzilla cards */
  name: string
  /** small line under the title with the official name (when the name differs) */
  showOracleName: boolean
  artist: string
  frame: FrameStyle
  color: FrameColor
  transform: ArtTransform
  /** null = keep the card's flavor text, '' = none */
  flavorText: string | null
  /** front (0) or back (1) face of double-faced cards */
  face: number
  /** rarity shown (set symbol colour, collector line); missing = the card's own */
  rarity?: Rarity
  /** small line bottom right (like the legal line of printed cards); missing = DEFAULT_FOOTER, '' = none */
  footer?: string
  /** false = hide reminder text (the explanations in parentheses); missing = show */
  reminderText?: boolean
  /** set whose symbol (and code in the collector line) is shown; missing = the card's own */
  setCode?: string
  /** own set symbol as data URL (PNG/SVG); wins over setCode */
  setSymbol?: string
  createdAt: number
  updatedAt: number
}

export type Rarity = 'common' | 'uncommon' | 'rare' | 'mythic'
export const RARITIES: Rarity[] = ['common', 'uncommon', 'rare', 'mythic']
export const RARITY_LABEL: Record<Rarity, string> = { common: 'Common', uncommon: 'Uncommon', rare: 'Rare', mythic: 'Mythic' }
export const DEFAULT_FOOTER = 'NOT FOR SALE'

export const FRAME_LABEL: Record<FrameStyle, string> = {
  original: 'Standard',
  standard: 'Standard',
  extended: 'Extended Art',
  fullart: 'Full Art',
  borderless: 'Full Art',
  textless: 'Textlos',
}

export const FRAME_HINT: Record<FrameStyle, string> = {
  original: 'Offizieller Rahmen seit 2015 – aus einem echten Kartenscan (in der gewählten Rahmenfarbe)',
  standard: 'Offizieller Rahmen seit 2015 – aus einem echten Kartenscan (in der gewählten Rahmenfarbe)',
  extended: 'Offizieller Extended-Art-Rahmen aus einem echten Scan – das Bild reicht bis an den Rand',
  fullart: 'Wie die Full-Art-Karten (z. B. Final Fantasy, Secret Lair): Bild über die ganze Karte, Schrift direkt auf dem Bild',
  borderless: 'Wie die Full-Art-Karten (z. B. Final Fantasy, Secret Lair): Bild über die ganze Karte, Schrift direkt auf dem Bild',
  textless: 'Full Art ohne Regeltext – nur Name, Typzeile und Stärke',
}

export const COLOR_LABEL: Record<FrameColor, string> = {
  auto: 'Automatisch',
  W: 'Weiß',
  U: 'Blau',
  B: 'Schwarz',
  R: 'Rot',
  G: 'Grün',
  M: 'Mehrfarbig (Gold)',
  A: 'Artefakt',
  L: 'Land',
}
