/**
 * Switching the account data when someone signs in or out (see ./accountData.ts).
 *
 * Sign-in: the device cache of another account is dropped; decks tried out while signed out are
 * kept and go into the account. Sign-out: everything of the account leaves this device.
 * The sync bookkeeping (which decks were already uploaded) is reset together with the data –
 * otherwise sync would read the emptied store as "deleted" and delete the decks in the account.
 */
import { ACCOUNT_KEYS, LEGACY_OWNER, accountOwner, setAccountOwner } from './accountData'
import { useDecks, type Deck } from '@/store/decks'
import { usePrints } from '@/store/prints'
import { useFavorites } from '@/store/favorites'
import { usePlayers } from '@/store/players'
import { clearGameStates, useGames } from '@/store/games'
import { clearCustomArtBlobs, useCustomArts } from '@/store/customArts'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyStore = { getState: () => any; getInitialState: () => any; setState: (s: any, replace?: boolean) => void }
const STORES: AnyStore[] = [useDecks, usePrints, useFavorites, usePlayers, useGames, useCustomArts] as unknown as AnyStore[]

function resetStores() {
  for (const url of Object.values(useCustomArts.getState().urls)) URL.revokeObjectURL(url)
  for (const s of STORES) s.setState(s.getInitialState(), true)
}

function clearSyncBookkeeping() {
  for (let i = localStorage.length - 1; i >= 0; i--) {
    const k = localStorage.key(i)
    if (k?.startsWith('mf-sync-')) localStorage.removeItem(k)
  }
}

/** Before sync starts for `uid`. */
export async function enterAccount(uid: string) {
  const prev = accountOwner()
  if (prev === uid) return
  if (prev === LEGACY_OWNER) {
    // signed in before owners were recorded: the cache is this account's data
    setAccountOwner(uid)
    return
  }
  // decks built while signed out ("ausprobieren") move into the account; another account's cache does not
  const tried: Deck[] = prev ? [] : useDecks.getState().decks
  resetStores()
  clearSyncBookkeeping()
  if (prev) await Promise.all([clearGameStates(), clearCustomArtBlobs()])
  setAccountOwner(uid)
  if (tried.length) useDecks.setState({ decks: tried })
  // write the (fresh) state of every store into the new account cache
  for (const s of STORES) s.setState({})
}

/** After sign-out (or when the session is gone): nothing of the account stays on this device. */
export async function leaveAccount() {
  if (!accountOwner()) return
  setAccountOwner(null)
  resetStores()
  clearSyncBookkeeping()
  for (const k of ACCOUNT_KEYS) localStorage.removeItem(k)
  await Promise.all([clearGameStates(), clearCustomArtBlobs()])
}
