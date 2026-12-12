/**
 * Switching account data when someone signs in or out (see ./accountData.ts).
 *
 * Account stores only live in memory, so there is nothing on the device to clean up for them:
 * - sign-in: decks tried out while signed out are kept and go into the account; if another
 *   account was signed in during this session, its data leaves memory first.
 * - sign-out / session gone: the account data leaves memory.
 * Saved games and own artworks (device data) are only removed by an explicit sign-out.
 */
import { DEVICE_KEYS } from './accountData'
import { useDecks, type Deck } from '@/store/decks'
import { usePrints } from '@/store/prints'
import { useFavorites } from '@/store/favorites'
import { usePlayers } from '@/store/players'
import { clearGameStates, useGames } from '@/store/games'
import { clearCustomArtBlobs, useCustomArts } from '@/store/customArts'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyStore = { getState: () => any; getInitialState: () => any; setState: (s: any, replace?: boolean) => void }
const ACCOUNT_STORES: AnyStore[] = [useDecks, usePrints, useFavorites, usePlayers] as unknown as AnyStore[]

let signedInAs: string | null = null

const resetAccountStores = () => {
  for (const s of ACCOUNT_STORES) s.setState(s.getInitialState(), true)
}

/** Before sync starts for `uid`. */
export function enterAccount(uid: string) {
  if (signedInAs === uid) return
  // decks built while signed out ("ausprobieren") move into the account; another account's data does not
  const tried: Deck[] = signedInAs ? [] : useDecks.getState().decks
  resetAccountStores()
  signedInAs = uid
  if (tried.length) useDecks.setState({ decks: tried })
}

/** The session is gone (signed out here or in another tab): the account data leaves memory. */
export function leaveAccount() {
  // nobody was signed in (e.g. the first auth answer before signing in): decks tried out stay
  if (!signedInAs) return
  signedInAs = null
  resetAccountStores()
}

/** Explicit sign-out: also remove the device data (saved games, own artworks). */
export async function clearDeviceData() {
  for (const url of Object.values(useCustomArts.getState().urls)) URL.revokeObjectURL(url)
  for (const s of [useGames, useCustomArts] as unknown as AnyStore[]) s.setState(s.getInitialState(), true)
  for (const k of DEVICE_KEYS) localStorage.removeItem(k)
  await Promise.all([clearGameStates(), clearCustomArtBlobs()])
}
