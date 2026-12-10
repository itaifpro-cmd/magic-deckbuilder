/** Custom artworks ("Eigene Artworks"): an existing card with your own picture, name and artist. */

/**
 * Frame designs – all modelled on official Magic frames (no fantasy frames):
 *  - original:   the card's own official scan (M15 frame); only art, name and artist are replaced
 *  - standard:   M15 standard frame
 *  - extended:   Extended Art (art reaches the black border left/right)
 *  - fullart:    Full Art (art behind the whole card, black border, translucent text box)
 *  - borderless: Randlos (art to the very edge, translucent text box)
 *  - textless:   Textlos (full art, only name and type line – like the textless promos)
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
  createdAt: number
  updatedAt: number
}

export const FRAME_LABEL: Record<FrameStyle, string> = {
  original: 'Original',
  standard: 'Standard',
  extended: 'Extended Art',
  fullart: 'Full Art',
  borderless: 'Randlos',
  textless: 'Textlos',
}

export const FRAME_HINT: Record<FrameStyle, string> = {
  original: 'Der offizielle Scan der Karte – nur Bild, Name und Artist werden ersetzt',
  standard: 'Klassischer Rahmen seit 2015 (M15)',
  extended: 'Bild reicht links und rechts bis zum schwarzen Rand',
  fullart: 'Bild hinter der ganzen Karte, Textbox durchscheinend',
  borderless: 'Ohne schwarzen Rand – das Bild läuft bis an die Kante',
  textless: 'Nur Name und Typzeile, wie bei textlosen Promos',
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
