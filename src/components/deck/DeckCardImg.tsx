/** Plain <img> of a deck entry that shows the own artwork ("Eigene Artworks") when the entry has one. */
import type { ImgHTMLAttributes } from 'react'
import { useDeckCardImage } from '@/store/customArts'

export function DeckCardImg({ card, ...rest }: { card: { image?: string; custom?: string } } & Omit<ImgHTMLAttributes<HTMLImageElement>, 'src'>) {
  const src = useDeckCardImage(card)
  return src ? <img src={src} {...rest} /> : null
}
