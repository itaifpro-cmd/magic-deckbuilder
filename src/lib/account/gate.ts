/**
 * Saving needs an account: `requireAccount` lets an action through when someone is signed in and
 * otherwise opens the sign-in dialog with the reason.
 */
import { useAuth } from '@/store/auth'
import { useUi } from '@/store/ui'
import { accountOwner } from './accountData'

/** Signed in – or still starting up with this device's account cache (session is being restored). */
export function hasAccount(): boolean {
  const a = useAuth.getState()
  if (a.user) return true
  return !a.ready && !!accountOwner()
}

/** true = go ahead; false = not signed in, the sign-in dialog is open */
export function requireAccount(reason: string): boolean {
  if (hasAccount()) return true
  useUi.getState().askLogin(reason)
  return false
}

/** React: is someone signed in (or the session still being restored)? */
export function useHasAccount(): boolean {
  const user = useAuth((s) => s.user)
  const ready = useAuth((s) => s.ready)
  return !!user || (!ready && !!accountOwner())
}

export const NEEDS_ACCOUNT = {
  deck: 'Decks werden in deinem Konto gespeichert. Melde dich an – dein Deck wird dann sofort übernommen.',
  prints: 'Lieblingsdrucke werden in deinem Konto gespeichert. Melde dich an, um sie zu nutzen.',
  favorites: 'Lieblingskarten werden in deinem Konto gespeichert. Melde dich an, um sie zu nutzen.',
  arts: 'Eigene Artworks gibt es mit Konto. Melde dich an, um sie zu nutzen.',
  play: 'Spiele gegen die KI, Spielstände und KI-Spieler gibt es mit Konto. Melde dich an, um zu spielen.',
  profile: 'Dein Spielerprofil wird in deinem Konto gespeichert. Melde dich an, um es zu bearbeiten.',
  share: 'Teilen und öffentliche Decks gibt es mit Konto. Melde dich an, um dein Deck zu zeigen.',
  backup: 'Ein Backup wird in dein Konto zurückgespielt. Melde dich zuerst an.',
} as const
