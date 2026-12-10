import { Home, Search, Library, Layers, Compass, Newspaper, Swords, Package, type LucideIcon } from 'lucide-react'

export interface NavItem {
  to: string
  label: string
  icon: LucideIcon
  match: (path: string) => boolean
  /** shown in the mobile bottom bar (max 5) */
  mobile?: boolean
}

export const NAV: NavItem[] = [
  { to: '/', label: 'Start', icon: Home, match: (p) => p === '/', mobile: true },
  { to: '/cards', label: 'Karten', icon: Search, match: (p) => p.startsWith('/cards'), mobile: true },
  { to: '/sets', label: 'Sets', icon: Library, match: (p) => p.startsWith('/sets') },
  { to: '/precons', label: 'Precons', icon: Package, match: (p) => p.startsWith('/precons') },
  { to: '/decks', label: 'Decks', icon: Layers, match: (p) => p.startsWith('/decks') || p.startsWith('/artworks') || p.startsWith('/favorites'), mobile: true },
  { to: '/discover', label: 'Entdecken', icon: Compass, match: (p) => p.startsWith('/discover') || p.startsWith('/commander') || p.startsWith('/advisor'), mobile: true },
  { to: '/news', label: 'News', icon: Newspaper, match: (p) => p.startsWith('/news') || p.startsWith('/gamechangers') },
  { to: '/play', label: 'Spielen', icon: Swords, match: (p) => p.startsWith('/play'), mobile: true },
]
