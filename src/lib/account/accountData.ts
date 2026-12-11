/**
 * Storage for everything that belongs to an account (decks, favourite prints, favourite cards, AI
 * players, saved games, own artworks). It is only written to this device while someone is signed
 * in – as a cache of their account, so the app starts fast and works offline. Signed out, these
 * stores live in memory only ("Deck ausprobieren": a deck can be built, saving needs an account).
 *
 * `mf-account-owner` says whose data the cache holds. Data from before this change that belonged
 * to nobody (local-only use) is discarded; a device that was signed in keeps its cache, it is that
 * account's data and gets synced.
 *
 * No store imports here (the stores import this file); resetting them lives in ./session.ts.
 */
import { createJSONStorage, type StateStorage } from 'zustand/middleware'

const OWNER_KEY = 'mf-account-owner'
const AUTH_HINT = 'mf-auth-hint'
/** cache of a device that was signed in before owners were recorded */
export const LEGACY_OWNER = 'legacy'

/** localStorage keys of the account stores */
export const ACCOUNT_KEYS = ['mf-decks', 'mf-print-favs', 'mf-favorites', 'mf-players', 'mf-games', 'mf-custom-arts'] as const

const ls = typeof localStorage !== 'undefined' ? localStorage : undefined

function initialOwner(): string | null {
  if (!ls) return null
  const owner = ls.getItem(OWNER_KEY)
  if (owner) return owner
  if (ls.getItem(AUTH_HINT)) {
    ls.setItem(OWNER_KEY, LEGACY_OWNER)
    return LEGACY_OWNER
  }
  // local-only data from before accounts were required: discarded
  for (const k of ACCOUNT_KEYS) ls.removeItem(k)
  return null
}

let owner: string | null = initialOwner()

export const accountOwner = () => owner

export function setAccountOwner(uid: string | null) {
  owner = uid
  if (!ls) return
  if (uid) ls.setItem(OWNER_KEY, uid)
  else ls.removeItem(OWNER_KEY)
}

const storage: StateStorage = {
  getItem: (name) => (owner && ls ? ls.getItem(name) : null),
  setItem: (name, value) => {
    if (!owner || !ls) return
    try {
      ls.setItem(name, value)
    } catch {
      /* quota */
    }
  },
  removeItem: (name) => ls?.removeItem(name),
}

/** `storage` option for the persisted account stores */
export const accountStorage = createJSONStorage(() => storage)
