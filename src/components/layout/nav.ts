import { Home, Crown, Layers, Swords, Newspaper, type LucideIcon } from 'lucide-react'

export interface NavItem {
  to: string
  label: string
  icon: LucideIcon
  match: (path: string) => boolean
}

export const NAV: NavItem[] = [
  { to: '/', label: 'Start', icon: Home, match: (p) => p === '/' },
  { to: '/commander', label: 'Commander', icon: Crown, match: (p) => p.startsWith('/commander') },
  { to: '/decks', label: 'Decks', icon: Layers, match: (p) => p.startsWith('/decks') },
  { to: '/play', label: 'Spielen', icon: Swords, match: (p) => p.startsWith('/play') },
  { to: '/news', label: 'News & Sets', icon: Newspaper, match: (p) => p.startsWith('/news') || p.startsWith('/sets') },
]
