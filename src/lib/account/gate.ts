/**
 * Saving needs an account: `requireAccount` lets an action through when someone is signed in and
 * otherwise opens the sign-in dialog with the reason.
 */
import { useAuth } from '@/store/auth'
import { useUi } from '@/store/ui'

const restoring = () => typeof localStorage !== 'undefined' && !!localStorage.getItem('mf-auth-hint')

/** Signed in – or still starting up while the session is being restored. */
export function hasAccount(): boolean {
  const a = useAuth.getState()
  if (a.user) return true
  return !a.ready && restoring()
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
  return !!user || (!ready && restoring())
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

/** React: the account's data is still on its way from the cloud (show a loader, not "no decks"). */
export function useAccountLoading(): boolean {
  const user = useAuth((s) => s.user)
  const ready = useAuth((s) => s.ready)
  const loaded = useAuth((s) => s.loaded)
  return user ? !loaded : !ready && restoring()
}
