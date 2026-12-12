/**
 * Where account data lives.
 *
 * Decks, favourite prints, favourite cards and AI players live ONLY in the account (Firestore).
 * They are never written to this device: the stores hold them in memory, filled from the cloud
 * after sign-in (lib/cloud/sync.ts). There is no device copy that could get out of step with the
 * account – and so nothing that sync could ever mistake for a deletion.
 *
 * Saved games and own artworks are device data (large, images): they stay on this device
 * (`deviceStorage`) and are removed when someone signs out.
 *
 * Copies that older versions of the app left on this device are read once (`legacyData`) and
 * moved into the account on the next sign-in, then removed here.
 *
 * No store imports here (the stores import this file).
 */
import { createJSONStorage, type StateStorage } from 'zustand/middleware'

const ls = typeof localStorage !== 'undefined' ? localStorage : undefined

/** keys older versions used for the account stores on this device */
export const LEGACY_KEYS = ['mf-decks', 'mf-print-favs', 'mf-favorites', 'mf-players'] as const
export type LegacyKey = (typeof LEGACY_KEYS)[number]
const OWNER_KEY = 'mf-account-owner'
/** device stores (removed on sign-out) */
export const DEVICE_KEYS = ['mf-games', 'mf-custom-arts'] as const

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type LegacyState = Record<string, any>

/** what an older version left on this device, and for whom (uid, 'legacy' = signed in before owners were recorded) */
let legacy: { owner: string | null; data: Partial<Record<LegacyKey, LegacyState>> } = { owner: null, data: {} }

function readLegacy() {
  if (!ls) return
  const owner = ls.getItem(OWNER_KEY)
  for (const k of LEGACY_KEYS) {
    const raw = ls.getItem(k)
    if (!raw) continue
    try {
      const state = (JSON.parse(raw) as { state?: LegacyState }).state
      if (state) legacy.data[k] = state
    } catch {
      /* unreadable – dropped */
    }
  }
  legacy.owner = owner
  // sync bookkeeping of older versions: never used again
  for (let i = ls.length - 1; i >= 0; i--) {
    const k = ls.key(i)
    if (k?.startsWith('mf-sync-')) ls.removeItem(k)
  }
}
readLegacy()

/** Old device copy that belongs to `uid` (or to whoever was signed in before owners were recorded). */
export function legacyData(uid: string): Partial<Record<LegacyKey, LegacyState>> {
  if (!legacy.owner || (legacy.owner !== uid && legacy.owner !== 'legacy')) return {}
  return legacy.data
}

/** The old copy is safely in the account (or belongs to nobody we can give it to): remove it here. */
export function dropLegacy(keys: readonly LegacyKey[] = LEGACY_KEYS) {
  for (const k of keys) {
    delete legacy.data[k]
    ls?.removeItem(k)
  }
  if (!Object.keys(legacy.data).length) {
    legacy = { owner: null, data: {} }
    ls?.removeItem(OWNER_KEY)
  }
}

const none: StateStorage = { getItem: () => null, setItem: () => undefined, removeItem: () => undefined }

/** `storage` option for the account stores: nothing is ever written to the device */
export const accountStorage = createJSONStorage(() => none)

/** `storage` option for saved games and own artworks (stay on this device) */
export const deviceStorage = createJSONStorage(() => ls ?? none)
